# Supply chain fixture

Inputs of `tests/plugins/firmware-supply-chain.test.ts` (plugin `firmware-supply-chain`). The tests copy
`tests/fixtures/elf/arm-none-eabi-after.elf` to `project/firmware/app.elf` (an MCU ELF without package metadata).

| File | What it holds | Expected |
|---|---|---|
| `project/conan.lock` | zlib 1.2.11 (Conan) | component `pkg:conan/zlib@1.2.11`; Grype matches CVE-2018-25032 and CVE-2022-37434 by CPE |
| `project/tools/requirements.txt` | PyYAML 5.3 (pinned) | component `pkg:pypi/pyyaml@5.3`; Grype matches GHSA-8q59-q68h-6hv4 (CVE-2020-14343) by package |
| `project/dependencies.lock` | ESP-IDF component manager lock: idf 4.4.0, espressif/led_strip 2.5.3, example/sensor_driver from git (commit) | three components from the helper; idf carries the CPE and matches ESP-IDF CVEs |
| `project/platformio.ini` | `lib_deps` with a version range | listed as not inventoried |
| `project/third_party/broken.zip` | not a zip archive | Syft keeps going; the SBOM has no component from it |
| `project/firmware/app.elf` | copied ARM ELF | listed under binaries without package metadata |
