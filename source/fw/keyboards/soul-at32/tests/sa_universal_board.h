/*
 * fw/tests/finder/fake.c's pretend boards as Soul AT32 keyboards
 * (sa_universal_board.c).
 */
#pragma once
#include "../../../tests/finder/fake.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"

extern uint8_t ub_page[SA_PAGE_SIZE], ub_wire_page[SA_PAGE_SIZE];
extern int ub_commits, ub_polls, ub_leaves;
extern void (*ub_poll_hook)(void);
extern uint16_t ub_noisy; // ADC channels another chip drives up and down
extern const board_t *const ub_boards[];

const board_t *ub_board(const char *name);
void ub_new(const board_t *b);
void ub_hold(uint8_t pin, int level); // another chip holds pin at 0/1, -1 lets go
void ub_power_cycle(void);
void ub_forbidden_mask(uint8_t mask[14]);
