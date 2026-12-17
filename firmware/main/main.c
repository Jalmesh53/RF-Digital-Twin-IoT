#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "lwip/sockets.h"
#include "nvs_flash.h"

#define WINDOW 20
#define RETRY 1u
#define READY 2u
#define START 3u
static const char *TAG = "rf";
static SemaphoreHandle_t lock;
static TaskHandle_t monitor;
static struct sockaddr_in peer;
static uint32_t boot;
static char device[13];

typedef struct {
    bool online, radio_valid;
    uint32_t epoch, reconnects, seq, probe_errors;
    int rssi, channel, frequency;
    int64_t rtt_us, jitter_us;
    unsigned count, lost;
} metrics_t;

static metrics_t state = {.rtt_us = -1, .jitter_us = -1};

static metrics_t snapshot(void)
{
    xSemaphoreTake(lock, portMAX_DELAY);
    metrics_t copy = state;
    xSemaphoreGive(lock);
    return copy;
}

static void network_event(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    static bool seen_ip;
    bool up = base == IP_EVENT && id == IP_EVENT_STA_GOT_IP;
    if (!up && base == IP_EVENT) {
        // DHCP lease expired. Force a fresh association.
        esp_wifi_disconnect();
    }
    xSemaphoreTake(lock, portMAX_DELAY);
    state = (metrics_t){
        .online = up, .epoch = state.epoch + 1,
        .probe_errors = state.probe_errors,
        .reconnects = state.reconnects + (up && seen_ip && !state.online),
        .rtt_us = -1, .jitter_us = -1
    };
    seen_ip |= up;
    xSemaphoreGive(lock);
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        ESP_LOGW(TAG, "Disconnected, reason %u", ((wifi_event_sta_disconnected_t *)data)->reason);
    }
    bool start = base == WIFI_EVENT && id == WIFI_EVENT_STA_START;
    xTaskNotify(monitor, start ? START : (up ? READY : RETRY), eSetValueWithOverwrite);
}

// Only initial station startup may connect immediately.
static TickType_t retry_delay(uint32_t *backoff)
{
    uint32_t seconds = *backoff ? *backoff : 1;
    *backoff = seconds >= 16 ? 30 : seconds * 2;
    return pdMS_TO_TICKS(seconds * 1000);
}

static void wifi_task(void *arg)
{
    uint32_t event, backoff = 1;
    bool connecting = false;
    TickType_t wait = portMAX_DELAY;
    for (;;) {
        if (xTaskNotifyWait(0, UINT32_MAX, &event, wait)) {
            connecting = false;
            if (event == RETRY) {
                wait = retry_delay(&backoff);
                continue;
            }
            backoff = 1;
            if (event == READY) ESP_LOGI(TAG, "Station has IPv4");
        }
        metrics_t m = snapshot();
        if (!m.online) {
            if (connecting) {
                ESP_LOGW(TAG, "Station still waiting for IPv4");
                connecting = false;
                esp_wifi_disconnect();
                wait = retry_delay(&backoff);
                continue;
            }
            esp_err_t err = esp_wifi_connect();
            if (err == ESP_OK) {
                connecting = true;
                wait = pdMS_TO_TICKS(30000); // Bound association and DHCP wait.
            } else {
                ESP_LOGW(TAG, "Connect: %s", esp_err_to_name(err));
                wait = retry_delay(&backoff);
            }
            continue;
        }
        wifi_ap_record_t ap;
        bool valid = esp_wifi_sta_get_ap_info(&ap) == ESP_OK &&
                     ap.primary >= 1 && ap.primary <= 14;
        xSemaphoreTake(lock, portMAX_DELAY);
        if (state.epoch == m.epoch) {
            state.radio_valid = valid;
            if (valid) {
                state.rssi = ap.rssi;
                state.channel = ap.primary;
                state.frequency = ap.primary == 14 ? 2484 : 2407 + 5 * ap.primary;
            }
        }
        xSemaphoreGive(lock);
        wait = pdMS_TO_TICKS(CONFIG_RF_RSSI_MS);
    }
}

// Each task owns its connected UDP socket. Rotate it on every link change.
static int open_peer(void)
{
    int fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (fd >= 0 && connect(fd, (struct sockaddr *)&peer, sizeof(peer)) < 0) {
        close(fd);
        return -1;
    }
    return fd;
}

// Connected UDP filters the sender. Only the exact echoed datagram qualifies.
static int64_t probe(int fd, uint32_t seq)
{
    uint32_t request[] = {htonl(0x52465031), htonl(boot), htonl(seq)};
    uint8_t reply[sizeof(request) + 1];
    int64_t start = esp_timer_get_time();
    int64_t deadline = start + CONFIG_RF_TIMEOUT_MS * 1000LL;
    if (send(fd, request, sizeof(request), MSG_DONTWAIT) != sizeof(request)) return -2;
    for (;;) {
        int64_t left = deadline - esp_timer_get_time();
        if (left <= 0) return -1;
        struct timeval timeout = {.tv_sec = left / 1000000, .tv_usec = left % 1000000};
        fd_set reads;
        FD_ZERO(&reads);
        FD_SET(fd, &reads);
        int rc = select(fd + 1, &reads, NULL, NULL, &timeout);
        if (rc < 0) return -2;
        if (!rc) continue;
        ssize_t n = recv(fd, reply, sizeof(reply), MSG_DONTWAIT);
        int64_t end = esp_timer_get_time();
        if (n < 0) return -2;
        if (end >= deadline) return -1;
        if (n == sizeof(request) && !memcmp(reply, request, sizeof(request))) {
            return end - start;
        }
        vTaskDelay(1); // Yield under a stream of invalid replies.
    }
}

// Single writer. Traverse the ring oldest first, skipping losses for jitter.
static void record(uint32_t epoch, uint32_t seq, int64_t rtt)
{
    static int64_t samples[WINDOW];
    static unsigned next;
    xSemaphoreTake(lock, portMAX_DELAY);
    if (state.epoch == epoch) {
        samples[next] = rtt;
        next = (next + 1) % WINDOW;
        if (state.count < WINDOW) state.count++;
        state.seq = seq;
        state.rtt_us = rtt;
        state.lost = 0;
        int64_t prev = -1, sum = 0;
        for (unsigned i = 0; i < state.count; ++i) {
            int64_t t = samples[(next + WINDOW - state.count + i) % WINDOW];
            if (t < 0) {
                state.lost++;
                continue;
            }
            if (prev >= 0) sum += t > prev ? t - prev : prev - t;
            prev = t;
        }
        unsigned good = state.count - state.lost;
        state.jitter_us = good > 1 ? sum / (good - 1) : -1;
    }
    xSemaphoreGive(lock);
}

static void probe_task(void *arg)
{
    uint32_t seq = 0, epoch = 0;
    int fd = -1;
    for (;;) {
        TickType_t start = xTaskGetTickCount();
        metrics_t m = snapshot();
        if (epoch != m.epoch && fd >= 0) {
            close(fd);
            fd = -1;
        }
        epoch = m.epoch;
        if (m.online) {
            if (fd < 0) fd = open_peer();
            int64_t result = fd < 0 ? -2 : probe(fd, ++seq);
            if (result == -2) {
                ESP_LOGW(TAG, "UDP probe socket error %d", errno);
                xSemaphoreTake(lock, portMAX_DELAY);
                state.probe_errors++;
                xSemaphoreGive(lock);
                if (fd >= 0) close(fd);
                fd = -1;
            } else {
                record(epoch, seq, result);
            }
        }
        if (!xTaskDelayUntil(&start, pdMS_TO_TICKS(CONFIG_RF_PROBE_MS))) vTaskDelay(1);
    }
}

static const char *number(char out[24], bool valid, int64_t value)
{
    if (!valid) return "null";
    snprintf(out, 24, "%" PRId64, value);
    return out;
}

static void report_task(void *arg)
{
    char json[640], fields[7][24];
    uint32_t epoch = 0;
    int fd = -1;
    for (;;) {
        metrics_t m = snapshot();
        if (fd >= 0 && epoch != m.epoch) {
            close(fd);
            fd = -1;
        }
        epoch = m.epoch;
        int n = snprintf(json, sizeof(json),
            "{\"type\":\"telemetry\",\"v\":1,\"device\":\"%s\",\"boot\":%" PRIu32
            ",\"uptime_ms\":%" PRId64 ",\"free_heap_bytes\":%" PRIu32
            ",\"connected\":%s,\"reconnects\":%" PRIu32
            ",\"probe_errors\":%" PRIu32
            ",\"rssi_dbm\":%s,\"channel\":%s,\"frequency_mhz\":%s"
            ",\"seq\":%s,\"rtt_us\":%s,\"jitter_us\":%s"
            ",\"window_count\":%u,\"lost\":%u,\"loss_pct\":%s}",
            device, boot, esp_timer_get_time() / 1000, esp_get_free_heap_size(),
            m.online ? "true" : "false", m.reconnects, m.probe_errors,
            number(fields[0], m.radio_valid, m.rssi),
            number(fields[1], m.radio_valid, m.channel),
            number(fields[2], m.radio_valid, m.frequency),
            number(fields[3], m.count, m.seq),
            number(fields[4], m.rtt_us >= 0, m.rtt_us),
            number(fields[5], m.jitter_us >= 0, m.jitter_us),
            m.count, m.lost,
            number(fields[6], m.count, m.count ? (100 * m.lost + m.count / 2) / m.count : 0));
        if (n < 0 || n >= sizeof(json)) {
            ESP_LOGE(TAG, "Telemetry formatting failed");
        } else {
            ESP_LOGI(TAG, "%s", json);
            if (m.online) {
                if (fd < 0) fd = open_peer();
                if (fd < 0 || send(fd, json, n, MSG_DONTWAIT) != n) {
                    ESP_LOGW(TAG, "Telemetry socket error %d", errno);
                    if (fd >= 0) close(fd);
                    fd = -1;
                }
            }
        }
        vTaskDelay(pdMS_TO_TICKS(CONFIG_RF_REPORT_MS));
    }
}

// Keep the full diagnostic image link-tested even with blank menuconfig defaults.
static bool __attribute__((noipa)) configure(wifi_config_t *config)
{
    peer.sin_family = AF_INET;
    peer.sin_port = htons(CONFIG_RF_PORT);
    if (!strlen(CONFIG_RF_SSID) || strlen(CONFIG_RF_SSID) > sizeof(config->sta.ssid) ||
        strlen(CONFIG_RF_PASSWORD) > sizeof(config->sta.password) ||
        inet_pton(AF_INET, CONFIG_RF_HOST, &peer.sin_addr) != 1 ||
        peer.sin_addr.s_addr == INADDR_ANY || peer.sin_addr.s_addr == INADDR_BROADCAST) {
        ESP_LOGE(TAG, "Set valid station credentials and laptop IPv4 in RF diagnostics");
        return false;
    }
    memcpy(config->sta.ssid, CONFIG_RF_SSID, strlen(CONFIG_RF_SSID));
    memcpy(config->sta.password, CONFIG_RF_PASSWORD, strlen(CONFIG_RF_PASSWORD));
    return true;
}

void app_main(void)
{
    wifi_config_t config = {0};
    if (!configure(&config)) return;
    ESP_ERROR_CHECK(nvs_flash_init());
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    ESP_ERROR_CHECK(esp_netif_create_default_wifi_sta() ? ESP_OK : ESP_FAIL);
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &config));
    uint8_t mac[6];
    ESP_ERROR_CHECK(esp_wifi_get_mac(WIFI_IF_STA, mac));
    snprintf(device, sizeof(device), "%02x%02x%02x%02x%02x%02x",
             mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    boot = esp_random();
    lock = xSemaphoreCreateMutex();
    ESP_ERROR_CHECK(lock ? ESP_OK : ESP_ERR_NO_MEM);
    ESP_ERROR_CHECK(xTaskCreate(wifi_task, "radio", 4096, NULL, 5, &monitor) == pdPASS
                    ? ESP_OK : ESP_ERR_NO_MEM);
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_START, network_event, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, network_event, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, network_event, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_LOST_IP, network_event, NULL));
    ESP_ERROR_CHECK(esp_wifi_start());
    ESP_ERROR_CHECK(xTaskCreate(probe_task, "probe", 4096, NULL, 4, NULL) == pdPASS
                    ? ESP_OK : ESP_ERR_NO_MEM);
    ESP_ERROR_CHECK(xTaskCreate(report_task, "report", 5120, NULL, 3, NULL) == pdPASS
                    ? ESP_OK : ESP_ERR_NO_MEM);
}
