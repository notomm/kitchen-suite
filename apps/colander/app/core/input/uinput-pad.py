#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Colander's virtual gamepad for Linux: an Xbox 360-style pad made with /dev/uinput (Python standard library only).
# Answers one JSON command per line, like the Windows and macOS agents: {"id", "op": "pad", "b", "lt", "rt", "lx", "ly", "rx", "ry"} / {"op": "close"}.
# Needs write access to /dev/uinput (a udev rule or the "input" group; see the manual).
import fcntl, json, os, struct, sys

UI_SET_EVBIT, UI_SET_KEYBIT, UI_SET_ABSBIT = 0x40045564, 0x40045565, 0x40045567
UI_DEV_CREATE, UI_DEV_DESTROY = 0x5501, 0x5502
EV_SYN, EV_KEY, EV_ABS = 0, 1, 3
ABS_X, ABS_Y, ABS_Z, ABS_RX, ABS_RY, ABS_RZ, ABS_HAT0X, ABS_HAT0Y = 0, 1, 2, 3, 4, 5, 0x10, 0x11
# XUSB button bits (same as Windows) -> Linux button codes
BUTTONS = {0x1000: 0x130, 0x2000: 0x131, 0x4000: 0x133, 0x8000: 0x134, 0x0100: 0x136, 0x0200: 0x137,
           0x0020: 0x13a, 0x0010: 0x13b, 0x0040: 0x13d, 0x0080: 0x13e}
EVENT = 'llHHi'          # struct input_event: timeval (2 longs), type, code, value


def out(o):
    sys.stdout.write(json.dumps(o) + '\n'); sys.stdout.flush()


def open_pad():
    try:
        fd = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
    except FileNotFoundError:
        return None, 'There is no /dev/uinput on this computer (load it with: sudo modprobe uinput).'
    except PermissionError:
        return None, 'Colander may not write to /dev/uinput. Allow it with a udev rule or the "input" group (see the manual, Gamepad on Linux).'
    fcntl.ioctl(fd, UI_SET_EVBIT, EV_KEY); fcntl.ioctl(fd, UI_SET_EVBIT, EV_ABS)
    for code in BUTTONS.values(): fcntl.ioctl(fd, UI_SET_KEYBIT, code)
    absmax, absmin = [0] * 64, [0] * 64
    for a in (ABS_X, ABS_Y, ABS_RX, ABS_RY): fcntl.ioctl(fd, UI_SET_ABSBIT, a); absmin[a], absmax[a] = -32768, 32767
    for a in (ABS_Z, ABS_RZ): fcntl.ioctl(fd, UI_SET_ABSBIT, a); absmin[a], absmax[a] = 0, 255
    for a in (ABS_HAT0X, ABS_HAT0Y): fcntl.ioctl(fd, UI_SET_ABSBIT, a); absmin[a], absmax[a] = -1, 1
    # struct uinput_user_dev: name[80], input_id (bustype USB, Microsoft, Xbox 360 pad, version), ff_effects_max, absmax/min/fuzz/flat[64]
    dev = struct.pack('80sHHHHi64i64i64i64i', b'Colander virtual gamepad (Xbox 360)', 0x03, 0x045E, 0x028E, 0x0110, 0,
                      *absmax, *absmin, *([0] * 64), *([0] * 64))
    os.write(fd, dev)
    fcntl.ioctl(fd, UI_DEV_CREATE)
    return fd, 'ok'


def emit(fd, typ, code, value): os.write(fd, struct.pack(EVENT, 0, 0, typ, code, value))


def report(fd, c):
    b = int(c.get('b', 0))
    for bit, code in BUTTONS.items(): emit(fd, EV_KEY, code, 1 if b & bit else 0)
    emit(fd, EV_ABS, ABS_HAT0X, -1 if b & 0x4 else 1 if b & 0x8 else 0)
    emit(fd, EV_ABS, ABS_HAT0Y, -1 if b & 0x1 else 1 if b & 0x2 else 0)
    emit(fd, EV_ABS, ABS_Z, int(c.get('lt', 0))); emit(fd, EV_ABS, ABS_RZ, int(c.get('rt', 0)))
    # Linux sticks point down for +Y, XInput up: flip Y
    emit(fd, EV_ABS, ABS_X, int(c.get('lx', 0))); emit(fd, EV_ABS, ABS_Y, -int(c.get('ly', 0)) if c.get('ly') != -32768 else 32767)
    emit(fd, EV_ABS, ABS_RX, int(c.get('rx', 0))); emit(fd, EV_ABS, ABS_RY, -int(c.get('ry', 0)) if c.get('ry') != -32768 else 32767)
    emit(fd, EV_SYN, 0, 0)


def main():
    fd, status = open_pad()
    sys.stdout.write('READY ' + json.dumps({'status': status}) + '\n'); sys.stdout.flush()   # the same greeting as the other agents
    if fd is None: return
    try:
        for line in sys.stdin:
            try:
                c = json.loads(line)
                if c.get('op') == 'close': break
                if c.get('op') == 'pad': report(fd, c)
                out({'id': c.get('id', 0), 'ok': True, 'r': True})
            except Exception as e:
                out({'id': 0, 'ok': False, 'r': str(e)})
    finally:
        try: report(fd, {}); fcntl.ioctl(fd, UI_DEV_DESTROY)
        except OSError: pass
        os.close(fd)


main()
