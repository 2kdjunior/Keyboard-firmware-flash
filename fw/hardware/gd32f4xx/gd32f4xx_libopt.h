/*
 * The parts of GigaDevice's GD32F4xx firmware library (BSD-3) the gd32f4xx
 * driver uses; gd32f4xx.h includes this file when USE_STDPERIPH_DRIVER is set.
 */
#pragma once

#include "gd32f4xx_adc.h"
#include "gd32f4xx_dma.h"
#include "gd32f4xx_fmc.h"
#include "gd32f4xx_fwdgt.h"
#include "gd32f4xx_gpio.h"
#include "gd32f4xx_misc.h"
#include "gd32f4xx_pmu.h"
#include "gd32f4xx_rcu.h"
#include "gd32f4xx_rtc.h"
// Only the TIMER register macros are used. The library's timer_init() has the
// same name as Soul's (include/hardware/timer_api.h), so it is renamed here and
// the library's timer source is not built.
#define timer_init gd32_lib_timer_init
#include "gd32f4xx_timer.h"
#undef timer_init
