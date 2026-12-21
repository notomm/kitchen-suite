#include <stdio.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
static volatile int quit = 0;
static void on_term(int s) { quit = 1; }
int main(int argc, char **argv) {
  int crash = 0, stubborn = 0;
  for (int i = 1; i < argc; i++) { if (!strcmp(argv[i], "--crash")) crash = 1; if (!strcmp(argv[i], "--stubborn")) stubborn = 1; }
  signal(SIGTERM, stubborn ? SIG_IGN : on_term);
  setvbuf(stdout, NULL, _IOLBF, 0);
  printf("TestGame starting, args=%d LEVEL=%s\n", argc - 1, getenv("LEVEL") ? getenv("LEVEL") : "-");
  fprintf(stderr, "warning: texture hero.png missing\n");
  for (int t = 0; !quit; t++) {
    printf("frame %d\n", t);
    if (crash && t == 4) { int *p = 0; *p = 1; }
    usleep(300000);
  }
  printf("bye\n"); return 0;
}
