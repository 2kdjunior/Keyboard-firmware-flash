/*
 * Soul Instant 68 reader: the order the two ADCs walk through the 23 sensor legs. GPL-3.0-or-later.
 * Both ADCs convert together, 12 steps a lap. X(step, ADC1 channel, ADC1 input index, ADC2 channel, ADC2 input index)
 * Input index = position in the leg list of common/instant_frame.h. NO_INPUT: read and thrown away (23 inputs, 24 places).
 * The same leg is never on both ADCs in one step (channel 10 is PF0 on ADC1 and PF1 on ADC2).
 */
#pragma once
#define NO_INPUT 255
#define READER_SCAN(X)                                              \
  X(0, 10, 0, 10, 1)          /* PF0 leg 5    PF1 leg 6  */         \
  X(1, 3, 8, 17, 10)          /* PA2 leg 14   PA4 leg 18 */         \
  X(2, 4, 9, 13, 11)          /* PA3 leg 17   PA5 leg 19 */         \
  X(3, 15, 16, 3, 12)         /* PB0 leg 24   PA6 leg 20 */         \
  X(4, 12, 17, 4, 13)         /* PB1 leg 25   PA7 leg 21 */         \
  X(5, 11, 20, 5, 14)         /* PB12 leg 34  PC4 leg 22 */         \
  X(6, 5, 21, 11, 15)         /* PB14 leg 36  PC5 leg 23 */         \
  X(7, 6, 2, 12, 18)          /* PC0 leg 8    PB2 leg 26 */         \
  X(8, 7, 3, 15, 22)          /* PC1 leg 9    PB15 leg 37 */        \
  X(9, 8, 4, 2, 7)            /* PC2 leg 10   PA1 leg 13 */         \
  X(10, 9, 5, 14, 19)         /* PC3 leg 11   PB11 leg 33 */        \
  X(11, 1, 6, 10, NO_INPUT)   /* PA0 leg 12   (PF1 again) */
#define READER_STEPS 12
