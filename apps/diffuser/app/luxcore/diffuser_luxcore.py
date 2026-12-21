# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Diffuser's LuxCoreRender driver (0.10). Diffuser starts it with the Python that ships with it
# (resources/luxcore/python) and talks to it over stdin/stdout, one JSON object per line:
#   -> {"cmd": "render", "id": 1, "cfg": "<render config>", "scn": "<scene>", "w": 960, "h": 540, "out": "<file>"}
#   <- {"type": "progress", "id": 1, "spp": 12.5, "total": 128, "elapsed": 3.2}
#   <- {"type": "done", "id": 1, "spp": 128, "seconds": 9.1, "engine": "PATHCPU", "denoised": true}
#      (the picture is in "out": width*height RGBA float32, rows bottom first, colour not tone mapped)
#   -> {"cmd": "stop"} ends the current picture early (its samples so far are kept); {"cmd": "quit"}.
# LuxCoreRender is Apache-2.0 licensed (https://luxcorerender.org).
import sys, os, json, time, threading, queue, array, traceback

# the protocol gets its own copy of stdout; everything else printed (pyluxcore's library checks,
# native logs) goes to stderr, so it can't break a message
PROTO = os.fdopen(os.dup(1), 'w', buffering=1, encoding='utf-8')
os.dup2(2, 1); sys.stdout = sys.stderr
def send(o):
    PROTO.write(json.dumps(o) + '\n'); PROTO.flush()

try:
    import pyluxcore as L
except Exception as e:  # missing or broken runtime
    send({'type': 'fatal', 'message': 'LuxCoreRender could not start: %s' % e}); sys.exit(1)

LOG = []
def log(s):
    LOG.append(s)
    if len(LOG) > 200: del LOG[:100]
L.Init(log)

def devices():
    out = []
    try:
        for d in L.GetOpenCLDeviceList():
            out.append({'name': d[0], 'type': d[1]})
    except Exception:
        pass
    return out

inbox = queue.Queue()
def reader():
    for line in sys.stdin:
        line = line.strip()
        if not line: continue
        try: inbox.put(json.loads(line))
        except Exception: pass
    inbox.put({'cmd': 'quit'})
threading.Thread(target=reader, daemon=True).start()

def render(job):
    t0 = time.time(); jid = job.get('id'); W, H = int(job['w']), int(job['h'])
    cfgp = L.Properties(); cfgp.SetFromString(job['cfg'])
    scnp = L.Properties(); scnp.SetFromString(job['scn'])
    scene = L.Scene(); scene.Parse(scnp)
    engine = cfgp.Get('renderengine.type').GetString()
    send({'type': 'progress', 'id': jid, 'spp': 0, 'total': job.get('spp', 0), 'elapsed': time.time() - t0, 'phase': 'prepare'})   # Start() builds the BVH (and traces caustic photons) before the first sample
    try:
        config = L.RenderConfig(cfgp, scene); session = L.RenderSession(config); session.Start()
    except Exception as e:
        if engine.endswith('OCL'):   # no usable GPU: the CPU does it
            send({'type': 'warn', 'id': jid, 'message': 'The GPU could not render (%s): using the CPU.' % str(e).splitlines()[0][:200]})
            cfgp.Set(L.Property('renderengine.type', ['PATHCPU'])); engine = 'PATHCPU'
            config = L.RenderConfig(cfgp, scene); session = L.RenderSession(config); session.Start()
        else:
            raise
    t_ready = time.time() - t0
    total = job.get('spp', 0); stopped = False; last = 0
    while True:
        time.sleep(0.1)
        session.UpdateStats(); st = session.GetStats()
        spp = st.Get('stats.renderengine.pass').GetFloat() if st.IsDefined('stats.renderengine.pass') else 0
        now = time.time()
        if now - last > 0.25:
            send({'type': 'progress', 'id': jid, 'spp': spp, 'total': total, 'elapsed': now - t0}); last = now
        try:
            while True:
                m = inbox.get_nowait()
                if m.get('cmd') in ('stop', 'quit'): stopped = True; inbox.put(m) if m.get('cmd') == 'quit' else None
        except queue.Empty:
            pass
        if stopped or session.HasDone(): break
    session.Stop()
    send({'type': 'progress', 'id': jid, 'spp': spp, 'total': total, 'elapsed': time.time() - t0, 'phase': 'denoise' if job.get('denoise') else 'finish'})
    film = session.GetFilm()
    rgb = array.array('f', bytes(W * H * 12)); film.GetOutputFloat(L.FilmOutputType.RGB_IMAGEPIPELINE, rgb)
    alpha = array.array('f', bytes(W * H * 4))
    try: film.GetOutputFloat(L.FilmOutputType.ALPHA, alpha)
    except Exception: alpha = array.array('f', [1.0]) * (W * H)
    out = array.array('f', bytes(W * H * 16))
    out[0::4] = rgb[0::3]; out[1::4] = rgb[1::3]; out[2::4] = rgb[2::3]; out[3::4] = alpha
    with open(job['out'], 'wb') as f: f.write(out.tobytes())
    del session, config, scene
    send({'type': 'done', 'id': jid, 'spp': spp, 'seconds': time.time() - t0, 'prepare': t_ready, 'engine': engine, 'stopped': stopped, 'denoised': bool(job.get('denoise'))})
    if os.environ.get('DIFFUSER_LUX_DEBUG'):
        with open(os.environ['DIFFUSER_LUX_DEBUG'], 'a') as f: f.write('prepare %.1fs total %.1fs spp %s\n%s\n---\n%s\n' % (t_ready, time.time() - t0, spp, job['cfg'], '\n'.join(LOG[-40:])))

send({'type': 'ready', 'version': L.Version(), 'devices': devices()})
while True:
    m = inbox.get()
    c = m.get('cmd')
    if c == 'quit': break
    if c == 'render':
        try: render(m)
        except Exception as e:
            send({'type': 'error', 'id': m.get('id'), 'message': str(e), 'log': LOG[-12:], 'trace': traceback.format_exc()[-1500:]})
    elif c == 'devices':
        send({'type': 'devices', 'devices': devices()})
PROTO.flush()
os._exit(0)   # pyluxcore can crash while Python tears it down; the work is done
