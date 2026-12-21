# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""
Native "Save as" / "Open" file dialogs without extra libraries:
  Windows : comdlg32 (GetSaveFileNameW / GetOpenFileNameW) through ctypes
  macOS   : AppleScript (osascript)
  Linux   : zenity or kdialog when installed
Each function returns a path string, "" when the user cancelled, or None when no dialog is available here.
"""
import os
import shutil
import subprocess
import sys


def _filters_win(filters):
    # filters: [("Pan project", ["pan"]), ...]
    s = ""
    for label, exts in filters:
        pat = ";".join("*." + e for e in exts)
        s += f"{label} ({pat})\0{pat}\0"
    return s + "All files (*.*)\0*.*\0\0"


def _win(save, title, name, folder, filters):
    import ctypes
    from ctypes import wintypes as W

    class OFN(ctypes.Structure):
        _fields_ = [("lStructSize", W.DWORD), ("hwndOwner", W.HWND), ("hInstance", W.HINSTANCE),
                    ("lpstrFilter", W.LPCWSTR), ("lpstrCustomFilter", W.LPWSTR), ("nMaxCustFilter", W.DWORD),
                    ("nFilterIndex", W.DWORD), ("lpstrFile", W.LPWSTR), ("nMaxFile", W.DWORD),
                    ("lpstrFileTitle", W.LPWSTR), ("nMaxFileTitle", W.DWORD), ("lpstrInitialDir", W.LPCWSTR),
                    ("lpstrTitle", W.LPCWSTR), ("Flags", W.DWORD), ("nFileOffset", W.WORD), ("nFileExtension", W.WORD),
                    ("lpstrDefExt", W.LPCWSTR), ("lCustData", W.LPARAM), ("lpfnHook", ctypes.c_void_p),
                    ("lpTemplateName", W.LPCWSTR), ("pvReserved", ctypes.c_void_p), ("dwReserved", W.DWORD),
                    ("FlagsEx", W.DWORD)]

    try:
        ctypes.windll.ole32.CoInitializeEx(None, 2)          # dialogs want a single-threaded apartment
    except OSError:
        pass
    buf = ctypes.create_unicode_buffer(name or "", 1024)
    flt = ctypes.create_unicode_buffer(_filters_win(filters))
    o = OFN()
    o.lStructSize = ctypes.sizeof(OFN)
    o.hwndOwner = ctypes.windll.user32.GetForegroundWindow()   # the Pan window: the dialog stays on top of it
    o.lpstrFilter = ctypes.cast(flt, W.LPCWSTR)
    o.nFilterIndex = 1
    o.lpstrFile = ctypes.cast(buf, W.LPWSTR)
    o.nMaxFile = 1024
    o.lpstrInitialDir = folder or None
    o.lpstrTitle = title
    o.lpstrDefExt = filters[0][1][0] if filters else None
    OFN_OVERWRITEPROMPT, OFN_NOCHANGEDIR, OFN_PATHMUSTEXIST, OFN_FILEMUSTEXIST, OFN_EXPLORER = 0x2, 0x8, 0x800, 0x1000, 0x80000
    o.Flags = OFN_EXPLORER | OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST | (OFN_OVERWRITEPROMPT if save else OFN_FILEMUSTEXIST)
    fn = ctypes.windll.comdlg32.GetSaveFileNameW if save else ctypes.windll.comdlg32.GetOpenFileNameW
    ok = fn(ctypes.byref(o))
    return buf.value if ok else ""


def _mac(save, title, name, folder, filters):
    esc = lambda s: str(s).replace("\\", "\\\\").replace('"', '\\"')
    loc = f' default location (POSIX file "{esc(folder)}")' if folder and os.path.isdir(folder) else ""
    if save:
        script = f'POSIX path of (choose file name with prompt "{esc(title)}" default name "{esc(name)}"{loc})'
    else:
        types = ", ".join(f'"{e}"' for _l, exts in filters for e in exts)
        script = f'POSIX path of (choose file with prompt "{esc(title)}"{" of type {" + types + "}" if types else ""}{loc})'
    r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else ""


def _linux(save, title, name, folder, filters):
    start = os.path.join(folder or os.path.expanduser("~"), name or "")
    if shutil.which("zenity"):
        cmd = ["zenity", "--file-selection", "--title", title, "--filename", start]
        if save:
            cmd += ["--save", "--confirm-overwrite"]
        for label, exts in filters:
            cmd += ["--file-filter", f"{label} | " + " ".join("*." + e for e in exts)]
    elif shutil.which("kdialog"):
        pat = " ".join("*." + e for _l, exts in filters for e in exts)
        cmd = ["kdialog", "--title", title, "--getsavefilename" if save else "--getopenfilename", start, pat]
    else:
        return None
    r = subprocess.run(cmd, capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else ""


def ask(save, title="Pan", name="", folder="", filters=(("Pan project", ["pan"]),)):
    try:
        if sys.platform == "win32":
            return _win(save, title, name, folder, list(filters))
        if sys.platform == "darwin":
            return _mac(save, title, name, folder, list(filters))
        return _linux(save, title, name, folder, list(filters))
    except Exception:
        return None
