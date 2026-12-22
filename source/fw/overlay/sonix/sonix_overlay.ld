/* Soul overlay for Sonix SN34F280: linked into the empty flash of the stock
 * image (AULA MINI 60 HE PRO v1.53: 0x17200-0x181FF, the cave OpenAula's
 * overlay used on hardware). The settings block comes first (fixed offset 0),
 * then the hook entry, then the rest. GPL-3.0-or-later. */
ENTRY(sx_tick_entry)

MEMORY
{
    CAVE (rx) : ORIGIN = 0x00017200, LENGTH = 0x00001000
}

SECTIONS
{
    .text ORIGIN(CAVE) :
    {
        KEEP(*(.soulcfg))
        . = ALIGN(4);
        KEEP(*(.text.sx_tick_entry))
        *(.text*)
        *(.rodata*)
        . = ALIGN(4);
    } > CAVE

    /* no initialised RAM data and no zeroed RAM: the stock startup code
     * would not set it up. The build fails if any appears. */
    .data : { *(.data*) } > CAVE
    .bss : { *(.bss*) *(COMMON) } > CAVE

    /DISCARD/ :
    {
        *(.ARM.exidx*)
        *(.ARM.extab*)
        *(.comment*)
        *(.note*)
    }
}
