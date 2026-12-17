"""Compile the production probe, retry, telemetry and rolling-window functions with deterministic host mocks."""
from pathlib import Path
import subprocess
import tempfile

source = Path(__file__).with_name("main").joinpath("main.c").read_text()


def section(start, end):
    i = source.index(start)
    return source[i:source.index(end, i)]


program = r"""
#define __USE_MINGW_ANSI_STDIO 1
#include <inttypes.h>
#include <stdint.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>

#define xSemaphoreTake(a,b)
#define xSemaphoreGive(a)
""" + section("#define WINDOW", "#define RETRY") + section("typedef struct", "static metrics_t snapshot") + r"""
#define CONFIG_RF_TIMEOUT_MS 500
#define htonl(x) (x)
#define MSG_DONTWAIT 0
#define FD_ZERO(x)
#define FD_SET(x,y)
typedef int fd_set, ssize_t;
struct timeval {long tv_sec,tv_usec;};
static uint32_t boot=55, packet[3];
static int64_t now;
static int mode, reads;
static int64_t esp_timer_get_time(void){return now;}
static void vTaskDelay(int n){now+=10000*n;}
static int send(int fd,void *p,size_t len,int flags){memcpy(packet,p,len);return mode==3?-1:len;}
static int select(int fd,void*a,void*b,void*d,struct timeval*t){return 1;}
static int recv(int fd,void *p,size_t len,int flags){
    ++reads; now+=1000;
    memcpy(p,packet,12);
    if(mode==1 || reads==1) ((char*)p)[8]^=1;
    if(mode==2) now=500000;
    return reads==2?13:12;
}
""" + section("static int64_t probe", "static void probe_task") + r"""
typedef unsigned TickType_t;
#define pdMS_TO_TICKS(ms) (ms)
""" + section("static TickType_t retry_delay", "static void wifi_task") + r"""
#define ESP_LOGI(tag,fmt,data) puts(data)
#define ESP_LOGW(...) assert(0)
#define ESP_LOGE(...) assert(0)
#define open_peer() 1
#define close(fd) ((void)0)
#define esp_get_free_heap_size() ((uint32_t)10000)
#define send(fd,p,n,f) (n)
#define vTaskDelay(ms) return
static const char device[]="000000000000";
static metrics_t snapshot(void){return state;}
""" + section("static const char *number", "// Keep the full") + r"""
int main(void){
    uint32_t retry=0;
    unsigned expected[]={1,2,4,8,16,30,30};
    for(unsigned i=0;i<7;i++)assert(retry_delay(&retry)==expected[i]*1000);
    report_task(NULL);
    state.online=state.radio_valid=true;
    state.channel=4; state.frequency=2427; state.rssi=-50;
    record(0,1,0); assert(state.rtt_us==0 && state.jitter_us==-1);
    record(0,2,-1); record(0,3,500);
    report_task(NULL);
    assert(state.jitter_us==500 && state.lost==1);
    for(int i=4;i<=23;i++)record(0,i,i%4==0?-1:500);
    assert(state.count==20 && state.lost==5 && state.jitter_us==0);
    record(0,24,600);assert(state.lost==4 && state.jitter_us==6);
    state=(metrics_t){.epoch=1};record(0,25,55);assert(!state.count);
    record(1,26,50);assert(state.count==1 && state.jitter_us==-1);
    assert(probe(1,42)==23000 && reads==3);
    mode=1;now=0;assert(probe(1,43)==-1 && now<512000);
    mode=2;now=0;assert(probe(1,44)==-1);
    mode=3;assert(probe(1,45)==-2);
    puts("Host assertions passed");
}
"""

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        exe = Path(folder) / "check.exe"
        subprocess.run(["gcc", "-std=c11", "-x", "c", "-", "-o", exe],
                       input=program, text=True, check=True)
        output = subprocess.run([exe], capture_output=True, text=True, check=True)
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from backend.main import Packet
        offline, online, result = output.stdout.splitlines()
        assert not Packet.model_validate_json(offline).connected
        sample = Packet.model_validate_json(online)
        assert sample.connected and sample.frequency_mhz == 2427 and sample.loss_pct == 33
        print(result, "including retry delays and two synthetic C reports validated by backend")
