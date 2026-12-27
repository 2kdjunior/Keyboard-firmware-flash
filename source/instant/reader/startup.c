/* Soul Instant 68 reader: vector table and start-up. No interrupt is ever switched on; every fault restarts the chip. GPL-3.0-or-later. */
#include "../common/instant_reader_build.h"
#include <stdint.h>

extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss, _siccm, _sccm, _eccm, _image_length;
extern int main(void);
extern __attribute__((noreturn)) void reset_chip(void);

__attribute__((noreturn)) void Reset_Handler(void) {
  const uint32_t *from = &_sidata;
  for (uint32_t *to = &_sdata; to < &_edata;) *to++ = *from++;
  from = &_siccm;
  for (uint32_t *to = &_sccm; to < &_eccm;) *to++ = *from++;
  for (uint32_t *to = &_sbss; to < &_ebss;) *to++ = 0;
  __asm volatile("dsb\n isb");
  main();
  reset_chip();
}

#define FAULTS_4 reset_chip, reset_chip, reset_chip, reset_chip
#define FAULTS_16 FAULTS_4, FAULTS_4, FAULTS_4, FAULTS_4
__attribute__((section(".isr_vector"), used)) void *const vectors[16] = {
    &_estack,   Reset_Handler, reset_chip, reset_chip, reset_chip, reset_chip, reset_chip, 0, 0, 0, 0,
    reset_chip, reset_chip,    0,          reset_chip, reset_chip,
};
__attribute__((section(".isr_vector.irq"), used)) void (*const irq_vectors[102])(void) = {
    FAULTS_16, FAULTS_16, FAULTS_16, FAULTS_16, FAULTS_16, FAULTS_16, FAULTS_4, reset_chip, reset_chip,
};
/* fixed place, 0x080001D8: "SIR1", build number, length */
__attribute__((section(".info"), used)) const uint32_t info[4] = {0x31524953u, INSTANT_READER_BUILD, (uint32_t)&_image_length, 0};
