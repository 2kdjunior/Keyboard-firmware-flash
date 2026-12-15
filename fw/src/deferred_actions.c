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

#include "deferred_actions.h"

#include "eeconfig.h"
#include "layout.h"

// Lock for the deferred action queue
static bool queue_lock;

// Deferred action queue, kept in push order. Actions that are not ready yet
// are compacted in place, so actions that become ready out of order (a
// shorter one pushed after a longer one) are never dropped.
static uint32_t queue_size;
static deferred_action_t queue[MAX_DEFERRED_ACTIONS];

static void deferred_action_execute(const deferred_action_t *action) {
  switch (action->type) {
  case DEFERRED_ACTION_TYPE_PRESS:
    layout_register(action->key, action->keycode);
    break;

  case DEFERRED_ACTION_TYPE_RELEASE:
    layout_unregister(action->key, action->keycode);
    break;

  case DEFERRED_ACTION_TYPE_TAP: {
    const deferred_action_t release = {
        .type = DEFERRED_ACTION_TYPE_RELEASE,
        .key = action->key,
        .keycode = action->keycode,
    };
    if (deferred_action_push(&release))
      // We only perform the tap action if the release action was successfully
      // enqueued. Otherwise, the key will be stuck in the pressed state.
      layout_register(action->key, action->keycode);
    break;
  }

  default:
    break;
  }
}

void deferred_action_init(void) {
  queue_lock = false;
  queue_size = 0;
}

bool deferred_action_push(const deferred_action_t *action) {
  if (queue_lock || queue_size >= MAX_DEFERRED_ACTIONS)
    return false;

  queue_lock = true;

  deferred_action_t *slot = &queue[queue_size++];
  *slot = *action;
  slot->ticks = CURRENT_PROFILE.tick_rate;

  queue_lock = false;

  return true;
}

bool deferred_action_cancel(uint8_t key, uint8_t keycode, uint8_t type) {
  if (queue_lock || queue_size == 0)
    return false;

  queue_lock = true;

  bool cancelled = false;
  for (uint32_t i = 0; i < queue_size; i++) {
    if (queue[i].key == key && queue[i].keycode == keycode &&
        queue[i].type == type) {
      memmove(&queue[i], &queue[i + 1],
              sizeof(deferred_action_t) * (queue_size - i - 1));
      queue_size--;
      cancelled = true;
      break;
    }
  }

  queue_lock = false;

  return cancelled;
}

void deferred_action_process(void) {
  static deferred_action_t buffer[MAX_DEFERRED_ACTIONS];

  if (queue_lock || queue_size == 0)
    return;

  queue_lock = true;

  // Copy the ready actions to a buffer to avoid the queue being locked while
  // executing those actions, and compact the rest in place
  uint32_t action_count = 0;
  uint32_t remaining = 0;
  for (uint32_t i = 0; i < queue_size; i++) {
    deferred_action_t action = queue[i];

    // Make sure the ticks are not greater than the tick rate
    action.ticks = M_MIN(action.ticks, CURRENT_PROFILE.tick_rate);
    if (action.ticks > 0) {
      // Decrement the ticks and keep the action if it is not ready yet
      action.ticks--;
      queue[remaining++] = action;
    } else
      buffer[action_count++] = action;
  }
  queue_size = remaining;

  queue_lock = false;

  // Execute all the actions
  for (uint32_t i = 0; i < action_count; i++)
    deferred_action_execute(&buffer[i]);
}

void deferred_action_clear(void) {
  deferred_action_t pending[MAX_DEFERRED_ACTIONS];

  if (queue_lock || queue_size == 0)
    return;

  queue_lock = true;

  const uint32_t count = queue_size;
  memcpy(pending, queue, sizeof(deferred_action_t) * count);
  queue_size = 0;

  queue_lock = false;

  // Releases of keys already pressed (the second half of a tap) happen now;
  // presses and taps that have not started are dropped, so nothing fires
  // after a profile switch or an advanced key reload
  for (uint32_t i = 0; i < count; i++)
    if (pending[i].type == DEFERRED_ACTION_TYPE_RELEASE)
      layout_unregister(pending[i].key, pending[i].keycode);
}
