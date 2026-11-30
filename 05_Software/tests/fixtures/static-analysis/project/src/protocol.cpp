// Planted C++ defects for the firmware-static-analysis tests; ../../README.md lists the expected checks.
#include "fw_libc.h"

struct Packet {
  int id;
};

int packet_id() {
  Packet *p = new Packet{7};
  int id = p->id;
  delete p;
  return p->id + id; // PLANT use after delete
}

void packet_array() {
  int *a = new int[4];
  delete a; // PLANT mismatched deallocation
}
