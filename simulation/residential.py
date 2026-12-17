"""Axis-aligned residential geometry shared by the solver and plan views."""
from collections import defaultdict
from itertools import pairwise

import numpy as np


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def bounds(c):
    half = c["materials"]["walls"][1] / 2
    for room in c["rooms"]:
        low = np.array(room["min_m"], float)
        high = low + room["size_m"]
        yield room["name"], low, high, low-half, high+half


def wall_segments(c):
    """Split collinear boundaries at every junction and assign each span once."""
    edges = defaultdict(list)
    rooms = list(bounds(c))
    names = {r[0] for r in rooms}
    require(len(names) == len(rooms) > 0 and not c["partitions"], "Invalid room list")
    for i, (name, low, high, a, b) in enumerate(rooms):
        require(np.all(low < high) and np.all(a >= 0) and np.all(b <= c["room_m"][:2]),
                "Invalid room bounds")
        for _, _, _, p, q in rooms[:i]:
            require(not (np.all(a < q) and np.all(b > p)), "Overlapping rooms or insufficient wall space")
        for axis in (0, 1):
            for side in (a, b):
                edges[axis, side[axis]].append((a[1-axis], b[1-axis], name))
    for box in c["obstacles"]:
        lo = np.array(box["min_m"][:2])
        hi = lo + box["size_m"][:2]
        require(any(np.all(lo >= low) and np.all(hi <= high) for _, low, high, _, _ in rooms),
                "Furniture crosses a wall")
    segments = []
    links = defaultdict(set)
    matched = 0
    for (axis, at), spans in edges.items():
        for left, right in pairwise(sorted({s for a, b, _ in spans for s in (a, b)})):
            owners = [name for a, b, name in spans if a <= left and right <= b]
            if not owners:
                continue
            cursor = left
            for o in sorted(c["openings"], key=lambda item: item["start_m"]):
                x = o["start_m"]
                if (axis, at) != (o["axis"], o["at_m"]) or not left <= x < right:
                    continue
                end = x + o["width_m"]
                require(cursor <= x < end <= right and 0 <= o["sill_m"] < o["sill_m"]+o["height_m"]
                        <= c["room_m"][2], "Opening overlaps a junction or another opening")
                require(o["state"] in ("open", "closed") and
                        (o["material"] in c["materials"] or
                         (o["material"] is None and o["state"] == "open")), "Invalid opening")
                if o["sill_m"] == 0 and len(owners) == 2:
                    for name in owners:
                        links[name].update(owners)
                if cursor < x:
                    segments.append((axis, at, cursor, x, None))
                segments.append((axis, at, x, end, o))
                matched += 1
                cursor = end
            if cursor < right:
                segments.append((axis, at, cursor, right, None))
    require(matched == len(c["openings"]), "Opening missing a supporting wall")
    reached = {rooms[0][0]}
    for _ in rooms:
        reached.update(set().union(*(links[name] for name in reached)))
    require(reached == names, "Disconnected room")
    return segments


def indoor(c, xyz):
    p = np.array(xyz[:2])
    if any(np.all(low < p) and np.all(p < high) for _, low, high, _, _ in bounds(c)):
        return True
    # Only an open internal passage may bridge the wall band.
    half = c["materials"]["walls"][1] / 2
    for o in c["openings"]:
        k = o["axis"]
        if (o["state"] == "open" and o["sill_m"] == 0 and xyz[2] < o["height_m"]
                and abs(p[k]-o["at_m"]) <= half
                and o["start_m"] < p[1-k] < o["start_m"]+o["width_m"]):
            return sum((a[1-k] < p[1-k] < b[1-k] and o["at_m"] in (a[k], b[k]))
                       for _, _, _, a, b in bounds(c)) == 2
    return False


def xy(axis, at, along):
    return [at, along] if axis == 0 else [along, at]


def add_surfaces(c, sheet):
    height = c["room_m"][2]
    for _, _, _, a, b in bounds(c):
        sheet("floor", [*a, 0], [*b, 0])
        if c["ceiling"]:
            sheet("ceiling", [*a, height], [*b, height])
    for axis, at, start, end, o in wall_segments(c):
        lo, hi = xy(axis, at, start), xy(axis, at, end)
        if not o:
            sheet("walls", lo+[0], hi+[height])
            continue
        sill = o["sill_m"]
        top = sill + o["height_m"]
        if sill:
            sheet("walls", lo+[0], hi+[sill])
        if top < height:
            sheet("walls", lo+[top], hi+[height])
        if o["state"] == "closed":
            sheet(o["material"], lo+[sill], hi+[top])


def draw(c, ax, plan=False):
    from matplotlib.patches import Rectangle
    for axis, at, start, end, o in wall_segments(c):
        color = "#203249" if not o else ("#0284c7" if o["material"] == "glass"
                                         else "#16805a" if o["state"] == "open" else "#ad541e")
        ax.plot(*zip(xy(axis, at, start), xy(axis, at, end)), color=color,
                lw=(7 if plan else 4) if not o else 2.5,
                linestyle="--" if o and o["state"] == "open" else "-", solid_capstyle="butt")
    if not plan:
        return
    for box in c["obstacles"]:
        x, y, _ = box["min_m"]
        w, h, _ = box["size_m"]
        ax.add_patch(Rectangle((x,y), w,h, fc="#f8e7cc", ec="#ba8742", lw=1.1))
        ax.text(x+w/2, y+h/2, box["name"], ha="center", va="center", rotation=90 if h > 2*w else 0)
    for room in c["rooms"]:
        x,y = room["label_m"] if "label_m" in room else np.add(room["min_m"], np.array(room["size_m"])/2)
        w,h = room["size_m"]
        note = "\n(inferred depth)" if "depth_source" in room else ""
        ax.text(x, y, f'{room["name"]}\n{w:g} x {h:g} m{note}', ha="center", va="center",
                fontsize=10, weight="bold", color="#16304a")


def floorplan(c, folder):
    import matplotlib.pyplot as plt
    from matplotlib.lines import Line2D
    fig, ax = plt.subplots(figsize=(8, 11), layout="constrained")
    w,h,_ = c["room_m"]
    ax.set(xlim=(0,w), ylim=(0,h), xlabel="X (m)", ylabel="Y (m)", aspect="equal")
    ax.set_axisbelow(True)
    ax.grid(color="#eef1f6")
    draw(c, ax, True)
    ax.scatter(*c["tx"]["xyz_m"][:2], marker="*", s=290, color="#ffc244", ec="#243247", zorder=6)
    for i, p in enumerate(c["rx_xy_m"], 1):
        ax.text(*p, str(i), color="white", ha="center", va="center",
                bbox=dict(boxstyle="circle", fc="#2457a1", ec="white"))
    ax.plot([.15,1.15],[.5,.5],color="#203249", lw=3)
    ax.text(.65,.61,"1 m",ha="center")
    ax.text(1.3, 1.25, "Star = router\n1-5 = virtual RX",ha="center",fontsize=9)
    ax.legend(handles=[Line2D([],[],color=color,label=name, lw=3,ls=style)
                       for name,color,style in [("Brick","#203249","-"),("Window","#0284c7","-"),
                       ("Open","#16805a","--"),("Closed door","#ad541e","-")]],
              loc="lower center", bbox_to_anchor=(.5,1), ncol=4, frameon=False)
    ax.set_title("1BHK   /   FIRST FLOOR\nApproximate reconstruction requiring physical confirmation",
                 loc="left", pad=36, fontsize=13)
    fig.savefig(folder/"home_floorplan.png", dpi=150)
    plt.close(fig)
