/*
 * The parts of GigaDevice's GD32F30x firmware library (BSD-3) the gd32f30x
 * driver uses; gd32f30x.h includes this file when USE_STDPERIPH_DRIVER is set.
 * Only the adc, dma, gpio, misc and rcu sources are compiled (build.py); the
 * other headers are here for their register names only. The FMC library is
 * never compiled: flash.c has its own page erase / word program code, so no
 * option-byte or mass-erase function can end up in the image.
 */
#pragma once

#include "gd32f30x_adc.h"
#include "gd32f30x_bkp.h"
#include "gd32f30x_dma.h"
#include "gd32f30x_fmc.h"
#include "gd32f30x_fwdgt.h"
#include "gd32f30x_gpio.h"
#include "gd32f30x_misc.h"
#include "gd32f30x_pmu.h"
#include "gd32f30x_rcu.h"
// Only the TIMER register macros are used. The library's timer_init() has the
// same name as Soul's (include/hardware/timer_api.h), so it is renamed here and
// the library's timer source is not built.
#define timer_init gd32_lib_timer_init
#include "gd32f30x_timer.h"
#undef timer_init
