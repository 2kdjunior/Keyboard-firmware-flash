/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

#pragma once

#include "common.h"

//--------------------------------------------------------------------+
// Layout API
//--------------------------------------------------------------------+

/**
 * @brief Initialize the layout module
 *
 * @return None
 */
void layout_init(void);

/**
 * @brief Let go of every key, advanced key, Quick Stop and Multi-tap at once
 * (Tournament mode switching). Held keys work again once pressed again.
 *
 * @return None
 */
void layout_release_all(void);

/**
 * @brief Load advanced keys
 *
 * This function loads the advanced keys from the current profile. It should be
 * called whenever the profile changes or the advanced keys are updated.
 *
 * @return None
 */
void layout_load_advanced_keys(void);

/**
 * @brief Layout task
 *
 * @return None
 */
void layout_task(void);

#if defined(MATRIX_CHANGE_HOOK)
// The matrix sets it when a key's `is_pressed` changes (src/matrix.c)
extern bool layout_key_changed;

/**
 * @brief Send what changed so far, in the middle of a scan
 *
 * The matrix calls it after each column it has worked on (r7): a press or
 * release goes to USB at once instead of after the whole scan. Costs a few
 * instructions when no key changed.
 *
 * @return None
 */
void layout_column_task(void);
#endif

/**
 * @brief Current layer (the highest active layer, else the default layer)
 *
 * @return Layer index
 */
uint8_t layout_current_layer(void);

/**
 * @brief Keycode a key has now, through transparent keys to the layers below
 *
 * @param key Key index
 *
 * @return Keycode
 */
uint8_t layout_current_keycode(uint8_t key);

/**
 * @brief Keycode a press of the key would send now: `layout_current_keycode`
 * with the WASD / arrow swap applied
 *
 * @param key Key index
 *
 * @return Keycode
 */
uint8_t layout_key_output(uint8_t key);

/**
 * @brief Type of the advanced key bound to a key on a layer (current profile)
 *
 * @param layer Layer
 * @param key Key index
 *
 * @return `AK_TYPE_NONE` if the key has none
 */
uint8_t layout_advanced_key_type(uint8_t layer, uint8_t key);

/**
 * @brief Keycode the key registered as a plain key and still holds
 *
 * @param key Key index
 *
 * @return `KC_NO` if the key is up or pressed as an advanced key
 */
uint8_t layout_active_keycode(uint8_t key);

/**
 * @brief Whether a held plain key or a Null Bind (SOCD) sends the keycode
 *
 * @param keycode Keycode
 *
 * @return true if the layout holds the keycode down
 */
bool layout_keycode_held(uint8_t keycode);

/**
 * @brief Set the profiles and layers in use
 *
 * Profiles and layers taken out of use are cleared: profiles to their
 * defaults, layers to transparent in every profile, without their advanced
 * keys. Profile 0 and layer 0 always stay.
 *
 * @param profiles 1 to NUM_PROFILES
 * @param layers 1 to NUM_LAYERS
 *
 * @return true if successful, false otherwise
 */
bool layout_set_in_use(uint8_t profiles, uint8_t layers);

/**
 * @brief Switch to a profile like the profile keys do (everything held is
 * let go first)
 *
 * @param profile Profile index
 *
 * @return false if the profile is not in use or the switch was not saved
 */
bool layout_select_profile(uint8_t profile);

/**
 * @brief Manually register a key press
 *
 * @param key Key code
 * @param keycode Key code
 *
 * @return None
 */
void layout_register(uint8_t key, uint8_t keycode);

/**
 * @brief Manually register a key release
 *
 * @param key Key code
 * @param keycode Key code
 *
 * @return None
 */
void layout_unregister(uint8_t key, uint8_t keycode);
