// Test game for Colander's fuzzer: an X11 window that prints every input it receives.
// --deadlock N : after N s stop doing anything (0 CPU, no output) -> freeze
// --crash N    : after N s crash with SIGSEGV
#include <X11/Xlib.h>
#include <X11/Xatom.h>
#include <X11/Xutil.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <time.h>
int main(int argc, char **argv) {
  int deadlock = -1, crash = -1, move = -1, moved = 0;
  for (int i = 1; i + 1 < argc; i++) { if (!strcmp(argv[i], "--deadlock")) deadlock = atoi(argv[i + 1]); if (!strcmp(argv[i], "--crash")) crash = atoi(argv[i + 1]); if (!strcmp(argv[i], "--move")) move = atoi(argv[i + 1]); }
  setvbuf(stdout, NULL, _IOLBF, 0);
  Display *d = XOpenDisplay(NULL); if (!d) { fprintf(stderr, "no display\n"); return 2; }
  Window w = XCreateSimpleWindow(d, DefaultRootWindow(d), 100, 100, 640, 480, 0, 0, 0x203040);
  long pid = getpid(); Atom a = XInternAtom(d, "_NET_WM_PID", False);
  XChangeProperty(d, w, a, XA_CARDINAL, 32, PropModeReplace, (unsigned char *)&pid, 1);
  XStoreName(d, w, "XTestGame");
  XSelectInput(d, w, KeyPressMask | KeyReleaseMask | ButtonPressMask | ButtonReleaseMask | PointerMotionMask);
  XMapWindow(d, w); XFlush(d);
  printf("xgame ready pid=%ld\n", pid);
  time_t start = time(NULL); long moves = 0;
  for (;;) {
    while (XPending(d)) {
      XEvent e; XNextEvent(d, &e);
      if (e.type == KeyPress || e.type == KeyRelease) printf("%s %s\n", e.type == KeyPress ? "keydown" : "keyup", XKeysymToString(XLookupKeysym(&e.xkey, 0)));
      else if (e.type == ButtonPress || e.type == ButtonRelease) printf("%s %d at %d,%d\n", e.type == ButtonPress ? "button-down" : "button-up", e.xbutton.button, e.xbutton.x, e.xbutton.y);
      else if (e.type == MotionNotify) { if (++moves % 10 == 0) printf("moves %ld (last %d,%d)\n", moves, e.xmotion.x, e.xmotion.y); }
    }
    long t = time(NULL) - start;
    if (deadlock >= 0 && t >= deadlock) { printf("deadlocking now\n"); for (;;) pause(); }
    if (crash >= 0 && t >= crash) { int *p = 0; *p = 1; }
    if (move >= 0 && t >= move && !moved) { moved = 1; XMoveResizeWindow(d, w, 40, 60, 800, 600); XFlush(d); printf("moved and resized\n"); }
    usleep(10000);
  }
}
