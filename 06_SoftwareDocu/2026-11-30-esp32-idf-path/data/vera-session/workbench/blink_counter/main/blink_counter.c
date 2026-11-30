#include <inttypes.h>
#include <stdint.h>

#include "driver/gpio.h"
#include "esp_err.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define LED_GPIO GPIO_NUM_2

static const char *const TAG = "blink_counter";

void app_main(void)
{
    const gpio_config_t led_config = {
        .pin_bit_mask = 1ULL << LED_GPIO,
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    ESP_ERROR_CHECK(gpio_config(&led_config));

    const TickType_t half_period = pdMS_TO_TICKS(500);
    TickType_t next_edge = xTaskGetTickCount();
    uint32_t counter = 0;

    for (;;) {
        if (counter == 3) {
            // Deliberate panic test: keep the NULL address opaque to the optimizer.
            volatile uintptr_t fault_address = 0;
            *(volatile uint32_t *)fault_address = 1;
        }
        ESP_ERROR_CHECK(gpio_set_level(LED_GPIO, 1));
        ESP_LOGI(TAG, "Counter: %" PRIu32, ++counter);
        xTaskDelayUntil(&next_edge, half_period);

        ESP_ERROR_CHECK(gpio_set_level(LED_GPIO, 0));
        xTaskDelayUntil(&next_edge, half_period);
    }
}
