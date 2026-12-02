# Starter catalog

The industrial catalog `cat-vera-starter`, version `2026-12-02.1`: 21 items with only the
values typed from public manufacturer product pages (se.com product pages, eaton.com SKU pages, read 2026-11-15),
each with its source and licence terms. It is a sample for trying the selection workflow, not a product range: check
a value against the current page before relying on it. `industrial_catalog_import {"starter": true}` writes the JSON
below as `electrical-automation-catalogs/cat-vera-starter.json`.

```json
{
 "kind": "vera-industrial-catalog",
 "format": 1,
 "id": "cat-vera-starter",
 "version": "2026-12-02.1",
 "title": "VERA starter catalog: Schneider Electric TeSys, Acti9, Altistart, Altivar, VarPlus and Eaton Bussmann C10G (values from public product pages, read 2026-11-15)",
 "sources": [
  {
   "id": "src-eaton-c10g16",
   "kind": "datasheet",
   "title": "C10G16 product page, Specifications",
   "publisher": "Eaton (eaton.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.eaton.com/gb/en-gb/skuPage.C10G16.html",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-eaton-c10g20",
   "kind": "datasheet",
   "title": "C10G20 product page, Specifications",
   "publisher": "Eaton (eaton.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.eaton.com/gb/en-gb/skuPage.C10G20.html",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-eaton-c10g32",
   "kind": "datasheet",
   "title": "C10G32 product page, Specifications",
   "publisher": "Eaton (eaton.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.eaton.com/gb/en-gb/skuPage.C10G32.html",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-a9f74216",
   "kind": "datasheet",
   "title": "A9F74216 product page, Specifications",
   "publisher": "Schneider Electric (se.com UAE)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/ae/en/product/A9F74216/miniature-circuit-breaker-mcb-acti9-ic60n-2p-16a-c-curve-6000a-iec-en-608981-10ka-iec-en-609472/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-a9f74316",
   "kind": "datasheet",
   "title": "A9F74316 product page, Specifications",
   "publisher": "Schneider Electric (se.com UAE)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/ae/en/product/A9F74316/miniature-circuit-breaker-mcb-acti9-ic60n-3p-16a-c-curve-6000a-iec-en-608981-10ka-iec-en-609472/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-a9f74340",
   "kind": "datasheet",
   "title": "A9F74340 product page, Specifications",
   "publisher": "Schneider Electric (se.com UAE)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/ae/en/product/A9F74340/miniature-circuit-breaker-mcb-acti9-ic60n-3p-40a-c-curve-6000a-iec-en-608981-10ka-iec-en-609472/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-ats22d32q",
   "kind": "datasheet",
   "title": "ATS22D32Q product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/ATS22D32Q/soft-starterats22control-220vpower-230v7-5kw-400-440v15kw/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-atv930u75n4",
   "kind": "datasheet",
   "title": "ATV930U75N4 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/ATV930U75N4/variable-speed-drive-atv930-75kw-400-480v-with-braking-unit-ip21/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-blrch125a150b48",
   "kind": "datasheet",
   "title": "BLRCH125A150B48 product page (VarPlus Can HDuty Capacitor - 12.5/15 kvar - 480 V - 50/60Hz), Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/BLRCH125A150B48/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-fa22893",
   "kind": "datasheet",
   "title": "FAQ FA22893 - differences between the tripping classes of thermal overload (Tripping Class Table, from IEC 60947-4-1)",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/faqs/FA22893/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-gv2me08",
   "kind": "datasheet",
   "title": "GV2ME08 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/GV2ME08/motor-circuit-breaker-tesys-gv2-3p-2-54-a-thermal-magnetic-screw-clamp-terminals/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-gv2me10",
   "kind": "datasheet",
   "title": "GV2ME10 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/GV2ME10/motor-circuit-breaker-tesys-gv2-3p-46-3-a-thermal-magnetic-screw-clamp-terminals/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-gv2me14",
   "kind": "datasheet",
   "title": "GV2ME14 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/GV2ME14/motor-circuit-breaker-tesys-gv2-3p-610-a-thermal-magnetic-screw-clamp-terminals/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-lad9v2",
   "kind": "datasheet",
   "title": "LAD9V2 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LAD9V2/mechanical-interlock-tesys-d-contactors-lc1d09d38-lc1dt20dt40/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-ladn11",
   "kind": "datasheet",
   "title": "LADN11 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LADN11/auxiliary-contact-block-tesys-d-1no-+-1nc-front-mounting-screw-clamp-terminals/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-lc1d09b7",
   "kind": "datasheet",
   "title": "LC1D09B7 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LC1D09B7/tesys-d-contactor-3p3-no-ac3-440-v-9-a-24-v-ac-coil/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-lc1d09p7",
   "kind": "datasheet",
   "title": "LC1D09P7 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LC1D09P7/tesys-d-contactor-3p3-no-ac3-440-v-9-a-230-v-ac-coil/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-lc1d12p7",
   "kind": "datasheet",
   "title": "LC1D12P7 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LC1D12P7/tesys-d-contactor-3p3-no-ac3-440-v-12-a-230-v-ac-coil/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-lc1d18p7",
   "kind": "datasheet",
   "title": "LC1D18P7 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LC1D18P7/tesys-d-contactor-3p3-no-ac3-440-v-18-a-230-v-ac-coil/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-lc1dfkp7",
   "kind": "datasheet",
   "title": "LC1DFKP7 product page (Capacitor contactor, TeSys D, 12.5 kVAR at 400 V/50 Hz, coil 230 V AC 50/60 Hz), Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LC1DFKP7/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-lrd21",
   "kind": "datasheet",
   "title": "LRD21 product page, Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LRD21/thermal-overload-relay-tesys-lrd-12-18-a-class-10a/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  },
  {
   "id": "src-se-lvr07125a40t",
   "kind": "datasheet",
   "title": "LVR07125A40T product page (Anti Harmonic detuned reactor 12.5kvar 190Hz (3.8) 7% 50Hz 400V), Specifications",
   "publisher": "Schneider Electric (se.com UK)",
   "revision": "web page as read 2026-11-15; no document revision shown",
   "date": "2026-11-15",
   "uri": "https://www.se.com/uk/en/product/LVR07125A40T/",
   "license": "Public manufacturer product page; individual values quoted with citation, no copy of the catalogue"
  }
 ],
 "families": [
  {
   "id": "fam-tesys-deca-lc1d",
   "manufacturer": "Schneider Electric",
   "name": "TeSys Deca Advanced contactors LC1D",
   "category": "contactor"
  },
  {
   "id": "fam-tesys-gv2me",
   "manufacturer": "Schneider Electric",
   "name": "TeSys GV2 motor circuit breakers GV2ME",
   "category": "motor-circuit-breaker"
  },
  {
   "id": "fam-tesys-deca-ladn",
   "manufacturer": "Schneider Electric",
   "name": "TeSys Deca auxiliary contact blocks LADN",
   "category": "auxiliary-contact-block"
  },
  {
   "id": "fam-acti9-ic60n",
   "manufacturer": "Schneider Electric",
   "name": "Acti9 iC60N miniature circuit breakers",
   "category": "miniature-circuit-breaker",
   "note": "Product pages give the instantaneous band 8 x In +/- 20 % but no operating time, no time-current gates and no let-through energy."
  },
  {
   "id": "fam-bussmann-c10g",
   "manufacturer": "Eaton",
   "name": "Bussmann series 10 x 38 mm cylindrical fuses gG",
   "category": "fuse-link",
   "note": "Product pages give no time-current data or I2t. Fig. H10 of the cited guide covers 4 < In < 16 A and 16 < In <= 63 A, so no conventional fusing current is cited for 16 A."
  },
  {
   "id": "fam-tesys-lrd",
   "manufacturer": "Schneider Electric",
   "name": "TeSys Deca thermal overload relays LRD",
   "category": "overload-relay"
  },
  {
   "id": "fam-tesys-lad9",
   "manufacturer": "Schneider Electric",
   "name": "TeSys Deca mechanical interlocks LAD9",
   "category": "mechanical-interlock"
  },
  {
   "id": "fam-altistart-22",
   "manufacturer": "Schneider Electric",
   "name": "Altistart 22 soft starters",
   "category": "softstarter",
   "note": "The product page gives IcL for standard applications only, no starts per hour and no heavy-duty rating."
  },
  {
   "id": "fam-altivar-process-atv900",
   "manufacturer": "Schneider Electric",
   "name": "Altivar Process ATV900 variable speed drives",
   "category": "variable-speed-drive",
   "note": "The product page gives no EMC category (only an integrated EMC filter), no maximum motor cable length and no derating factor between 50 and 60 °C."
  },
  {
   "id": "fam-varplus-can-hduty",
   "manufacturer": "Schneider Electric",
   "name": "VarPlus Can HDuty capacitors (PowerLogic)",
   "category": "capacitor"
  },
  {
   "id": "fam-lvr-detuned",
   "manufacturer": "Schneider Electric",
   "name": "PowerLogic PFC detuned reactors LVR",
   "category": "detuned-reactor",
   "note": "The product page names no capacitor to pair with; no cited capacitor/reactor combination table is part of this catalog."
  },
  {
   "id": "fam-tesys-d-capacitor",
   "manufacturer": "Schneider Electric",
   "name": "TeSys Deca capacitor duty contactors LC1D.K",
   "category": "capacitor-contactor"
  }
 ],
 "items": [
  {
   "id": "itm-a9f74216",
   "family": "fam-acti9-ic60n",
   "orderCode": "A9F74216",
   "name": "Acti9 iC60N MCB 2P 16 A C curve",
   "attributes": {
    "poles": "2P",
    "curveCode": "C",
    "utilisationCategory": "Category A conforming to EN/IEC 60947-2",
    "limitationClass": "3 conforming to EN/IEC 60898-1",
    "deviceShortName": "IC60N"
   },
   "parameters": [
    {
     "name": "ratedCurrent",
     "value": 16,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-a9f74216",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedVoltage",
     "value": 440,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      }
     },
     "note": "Highest AC [Ue] listed (12...133, 220...240, 380...415 and 440 V AC 50/60 Hz)",
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 36,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 12,
       "unit": "V"
      },
      "voltageMax": {
       "value": 133,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 27,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 12,
       "unit": "V"
      },
      "voltageMax": {
       "value": 133,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 20,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 15,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 10,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 7.5,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 6,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 4.5,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedBreakingCapacity",
     "value": 6000,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 400,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60898-1"
      }
     },
     "note": "[Icn]",
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripMultiple",
     "value": 8,
     "unit": "1",
     "basis": "input",
     "note": "Magnetic tripping limit 8 x In +/- 20 %",
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripTolerance",
     "value": 20,
     "unit": "%",
     "basis": "input",
     "note": "Magnetic tripping limit 8 x In +/- 20 %",
     "source": {
      "id": "src-se-a9f74216",
      "table": "Complementary"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-a9f74316",
   "family": "fam-acti9-ic60n",
   "orderCode": "A9F74316",
   "name": "Acti9 iC60N MCB 3P 16 A C curve",
   "attributes": {
    "poles": "3P",
    "curveCode": "C",
    "utilisationCategory": "Category A conforming to EN/IEC 60947-2",
    "limitationClass": "3 conforming to EN/IEC 60898-1",
    "deviceShortName": "IC60N"
   },
   "parameters": [
    {
     "name": "ratedCurrent",
     "value": 16,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-a9f74316",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedVoltage",
     "value": 440,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      }
     },
     "note": "Highest AC [Ue] listed (12...133, 220...240, 380...415 and 440 V AC 50/60 Hz)",
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 36,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 12,
       "unit": "V"
      },
      "voltageMax": {
       "value": 133,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 27,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 12,
       "unit": "V"
      },
      "voltageMax": {
       "value": 133,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 20,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 15,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 10,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 7.5,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 6,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 4.5,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedBreakingCapacity",
     "value": 6000,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 400,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60898-1"
      }
     },
     "note": "[Icn]",
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripMultiple",
     "value": 8,
     "unit": "1",
     "basis": "input",
     "note": "Magnetic tripping limit 8 x In +/- 20 %",
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripTolerance",
     "value": 20,
     "unit": "%",
     "basis": "input",
     "note": "Magnetic tripping limit 8 x In +/- 20 %",
     "source": {
      "id": "src-se-a9f74316",
      "table": "Complementary"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-a9f74340",
   "family": "fam-acti9-ic60n",
   "orderCode": "A9F74340",
   "name": "Acti9 iC60N MCB 3P 40 A C curve",
   "attributes": {
    "poles": "3P",
    "curveCode": "C",
    "utilisationCategory": "Category A conforming to EN/IEC 60947-2",
    "limitationClass": "3 conforming to EN/IEC 60898-1",
    "deviceShortName": "IC60N"
   },
   "parameters": [
    {
     "name": "ratedCurrent",
     "value": 40,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-a9f74340",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedVoltage",
     "value": 440,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      }
     },
     "note": "Highest AC [Ue] listed (12...133, 220...240, 380...415 and 440 V AC 50/60 Hz)",
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 36,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 12,
       "unit": "V"
      },
      "voltageMax": {
       "value": 133,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 27,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 12,
       "unit": "V"
      },
      "voltageMax": {
       "value": 133,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 20,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 15,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 10,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 7.5,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 6,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacity",
     "value": 4.5,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedBreakingCapacity",
     "value": 6000,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 400,
       "unit": "V"
      },
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "EN/IEC 60898-1"
      }
     },
     "note": "[Icn]",
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripMultiple",
     "value": 8,
     "unit": "1",
     "basis": "input",
     "note": "Magnetic tripping limit 8 x In +/- 20 %",
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripTolerance",
     "value": 20,
     "unit": "%",
     "basis": "input",
     "note": "Magnetic tripping limit 8 x In +/- 20 %",
     "source": {
      "id": "src-se-a9f74340",
      "table": "Complementary"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-ats22d32q",
   "family": "fam-altistart-22",
   "orderCode": "ATS22D32Q",
   "name": "Altistart 22 soft starter, 32 A, 230 V control, 230...440 V supply",
   "attributes": {
    "bypass": "internal",
    "motorThermalProtection": "integrated",
    "utilisationCategory": "AC-53a",
    "productSpecificApplication": "Pumps and fans"
   },
   "parameters": [
    {
     "name": "ratedCurrent",
     "value": 32,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "dutyClass": {
       "text": "standard"
      },
      "ambientTemperatureMax": {
       "value": 40,
       "unit": "°C"
      },
      "altitudeMax": {
       "value": 1000,
       "unit": "m"
      }
     },
     "source": {
      "id": "src-se-ats22d32q",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "currentLimitMax",
     "value": 3.5,
     "unit": "1",
     "basis": "input",
     "source": {
      "id": "src-se-ats22d32q",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "supplyVoltageMin",
     "value": 195,
     "unit": "V",
     "basis": "input",
     "source": {
      "id": "src-se-ats22d32q",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "supplyVoltageMax",
     "value": 484,
     "unit": "V",
     "basis": "input",
     "source": {
      "id": "src-se-ats22d32q",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientDeratingPerKelvin",
     "value": 2.2,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "ambientTemperatureMin": {
       "value": 40,
       "unit": "°C"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      }
     },
     "source": {
      "id": "src-se-ats22d32q",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "altitudeDeratingPer100m",
     "value": 2.2,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "altitudeMin": {
       "value": 1000,
       "unit": "m"
      },
      "altitudeMax": {
       "value": 2000,
       "unit": "m"
      }
     },
     "source": {
      "id": "src-se-ats22d32q",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMin",
     "value": -10,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-ats22d32q",
      "table": "Environment"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-atv930u75n4",
   "family": "fam-altivar-process-atv900",
   "orderCode": "ATV930U75N4",
   "name": "Altivar Process ATV930 variable speed drive, 7.5 kW normal duty, 400/480 V, braking unit, IP21",
   "attributes": {
    "brakingChopper": "integrated",
    "emcFilter": "integrated",
    "motorThermalProtection": "integrated"
   },
   "parameters": [
    {
     "name": "ratedCurrent",
     "value": 16.5,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "dutyClass": {
       "text": "normal"
      },
      "switchingFrequency": {
       "value": 4,
       "unit": "kHz"
      },
      "ambientTemperatureMax": {
       "value": 50,
       "unit": "°C"
      },
      "altitudeMax": {
       "value": 1000,
       "unit": "m"
      }
     },
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 12.7,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "dutyClass": {
       "text": "heavy"
      },
      "switchingFrequency": {
       "value": 4,
       "unit": "kHz"
      },
      "ambientTemperatureMax": {
       "value": 50,
       "unit": "°C"
      },
      "altitudeMax": {
       "value": 1000,
       "unit": "m"
      }
     },
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "overloadCurrent",
     "value": 19.8,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "dutyClass": {
       "text": "normal"
      },
      "overloadTime": {
       "value": 60,
       "unit": "s"
      }
     },
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "overloadCurrent",
     "value": 19.1,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "dutyClass": {
       "text": "heavy"
      },
      "overloadTime": {
       "value": 60,
       "unit": "s"
      }
     },
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "supplyVoltageMin",
     "value": 380,
     "unit": "V",
     "basis": "input",
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "supplyVoltageMax",
     "value": 480,
     "unit": "V",
     "basis": "input",
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "inputCurrentMax",
     "value": 13.8,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 7.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "dutyClass": {
       "text": "normal"
      }
     },
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 5.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "dutyClass": {
       "text": "heavy"
      }
     },
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "altitudeDeratingPer100m",
     "value": 1,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "altitudeMin": {
       "value": 1000,
       "unit": "m"
      },
      "altitudeMax": {
       "value": 4800,
       "unit": "m"
      }
     },
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMin",
     "value": -15,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-atv930u75n4",
      "table": "Environment"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-blrch125a150b48",
   "family": "fam-varplus-can-hduty",
   "orderCode": "BLRCH125A150B48",
   "name": "VarPlus Can HDuty Capacitor - 12.5/15 kvar - 480 V - 50/60Hz",
   "attributes": {
    "duty": "heavy-duty",
    "standards": "IEC 60831-1, IEC 60831-2"
   },
   "parameters": [
    {
     "name": "reactivePower",
     "value": 12.5,
     "unit": "kvar",
     "basis": "input",
     "note": "Electrical parameters 12.5 kvar 480 V 50 Hz",
     "source": {
      "id": "src-se-blrch125a150b48",
      "table": "Main"
     },
     "status": "confirmed",
     "conditions": {
      "voltage": {
       "value": 480,
       "unit": "V"
      },
      "frequency": {
       "value": 50,
       "unit": "Hz"
      }
     }
    },
    {
     "name": "reactivePower",
     "value": 15,
     "unit": "kvar",
     "basis": "input",
     "note": "Electrical parameters 15 kvar 480 V 60 Hz",
     "source": {
      "id": "src-se-blrch125a150b48",
      "table": "Main"
     },
     "status": "confirmed",
     "conditions": {
      "voltage": {
       "value": 480,
       "unit": "V"
      },
      "frequency": {
       "value": 60,
       "unit": "Hz"
      }
     }
    },
    {
     "name": "ratedVoltage",
     "value": 480,
     "unit": "V",
     "basis": "input",
     "note": "Rated voltage 480 V AC 50/60 Hz",
     "source": {
      "id": "src-se-blrch125a150b48",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "overcurrentRatio",
     "value": 1.8,
     "unit": "1",
     "basis": "input",
     "note": "continuous overcurrent capacity 1.8 x In",
     "source": {
      "id": "src-se-blrch125a150b48",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "nonLinearShareMax",
     "value": 20,
     "unit": "%",
     "basis": "input",
     "note": "Network harmonic content <= 20 %",
     "source": {
      "id": "src-se-blrch125a150b48",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "capacitanceToleranceMax",
     "value": 10,
     "unit": "%",
     "basis": "input",
     "note": "Capacitance tolerance - 5 % to 10 %",
     "source": {
      "id": "src-se-blrch125a150b48",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMax",
     "value": 55,
     "unit": "°C",
     "basis": "input",
     "note": "Ambient air temperature for operation -25...55 °C",
     "source": {
      "id": "src-se-blrch125a150b48",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMin",
     "value": -25,
     "unit": "°C",
     "basis": "input",
     "note": "Ambient air temperature for operation -25...55 °C",
     "source": {
      "id": "src-se-blrch125a150b48",
      "table": "Environment"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-c10g16",
   "family": "fam-bussmann-c10g",
   "orderCode": "C10G16",
   "name": "Eaton Bussmann 10 x 38 mm cylindrical fuse 16 A gG 500 V AC",
   "attributes": {
    "fuseClass": "gG",
    "size": "10 x 38 mm"
   },
   "parameters": [
    {
     "name": "ratedCurrent",
     "value": 16,
     "unit": "A",
     "basis": "input",
     "note": "Amperage Rating",
     "source": {
      "id": "src-eaton-c10g16",
      "table": "Electrical data"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedVoltage",
     "value": 500,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      }
     },
     "note": "Voltage rating, Voltage type AC",
     "source": {
      "id": "src-eaton-c10g16",
      "table": "Electrical data"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedBreakingCapacity",
     "value": 120,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMax": {
       "value": 500,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60269"
      }
     },
     "note": "Breaking capacity 120 kA; the page gives one rated breaking capacity and one rated voltage (IEC 60269 rates it at the rated voltage)",
     "source": {
      "id": "src-eaton-c10g16",
      "table": "Electrical data"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-c10g20",
   "family": "fam-bussmann-c10g",
   "orderCode": "C10G20",
   "name": "Eaton Bussmann 10 x 38 mm cylindrical fuse 20 A gG 500 V AC",
   "attributes": {
    "fuseClass": "gG",
    "size": "10 x 38 mm"
   },
   "parameters": [
    {
     "name": "ratedCurrent",
     "value": 20,
     "unit": "A",
     "basis": "input",
     "note": "Amperage Rating",
     "source": {
      "id": "src-eaton-c10g20",
      "table": "Electrical data"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedVoltage",
     "value": 500,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      }
     },
     "note": "Voltage rating, Voltage type AC",
     "source": {
      "id": "src-eaton-c10g20",
      "table": "Electrical data"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedBreakingCapacity",
     "value": 120,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMax": {
       "value": 500,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60269"
      }
     },
     "note": "Breaking capacity 120 kA; the page gives one rated breaking capacity and one rated voltage (IEC 60269 rates it at the rated voltage)",
     "source": {
      "id": "src-eaton-c10g20",
      "table": "Electrical data"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-c10g32",
   "family": "fam-bussmann-c10g",
   "orderCode": "C10G32",
   "name": "Eaton Bussmann 10 x 38 mm cylindrical fuse 32 A gG 400 V AC",
   "attributes": {
    "fuseClass": "gG",
    "size": "10 x 38 mm"
   },
   "parameters": [
    {
     "name": "ratedCurrent",
     "value": 32,
     "unit": "A",
     "basis": "input",
     "note": "Amperage Rating",
     "source": {
      "id": "src-eaton-c10g32",
      "table": "Electrical data"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedVoltage",
     "value": 400,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      }
     },
     "note": "Voltage rating, Voltage type AC",
     "source": {
      "id": "src-eaton-c10g32",
      "table": "Electrical data"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedBreakingCapacity",
     "value": 120,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMax": {
       "value": 400,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60269"
      }
     },
     "note": "Breaking capacity 120 kA; the page gives one rated breaking capacity and one rated voltage (IEC 60269 rates it at the rated voltage)",
     "source": {
      "id": "src-eaton-c10g32",
      "table": "Electrical data"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-gv2me08",
   "family": "fam-tesys-gv2me",
   "orderCode": "GV2ME08",
   "name": "TeSys GV2 motor circuit breaker 3P, 2.5...4 A, thermal-magnetic",
   "attributes": {
    "poles": "3P",
    "tripUnit": "Thermal-magnetic",
    "deviceShortName": "GV2ME"
   },
   "parameters": [
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "settingCurrentMin",
     "value": 2.5,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "settingCurrentMax",
     "value": 4,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripCurrent",
     "value": 74,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 100,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 230,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 100,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 400,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 100,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 100,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 500,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 3,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 690,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacityRatio",
     "value": 100,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 400,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacityRatio",
     "value": 75,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 690,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedImpulseVoltage",
     "value": 6,
     "unit": "kV",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "powerLossPerPole",
     "value": 2.5,
     "unit": "W",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me08",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMin",
     "value": -20,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me08",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMax",
     "value": 60,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me08",
      "table": "Environment"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-gv2me10",
   "family": "fam-tesys-gv2me",
   "orderCode": "GV2ME10",
   "name": "TeSys GV2 motor circuit breaker 3P, 4...6.3 A, thermal-magnetic",
   "attributes": {
    "poles": "3P",
    "tripUnit": "Thermal-magnetic",
    "deviceShortName": "GV2ME"
   },
   "parameters": [
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "settingCurrentMin",
     "value": 4,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "settingCurrentMax",
     "value": 6.3,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripCurrent",
     "value": 91,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 100,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 230,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 100,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 400,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 50,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 50,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 500,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 3,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 690,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacityRatio",
     "value": 100,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 400,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacityRatio",
     "value": 75,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 690,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedImpulseVoltage",
     "value": 6,
     "unit": "kV",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "powerLossPerPole",
     "value": 2.5,
     "unit": "W",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me10",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMin",
     "value": -20,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me10",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMax",
     "value": 60,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me10",
      "table": "Environment"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-gv2me14",
   "family": "fam-tesys-gv2me",
   "orderCode": "GV2ME14",
   "name": "TeSys GV2 motor circuit breaker 3P, 6...10 A, thermal-magnetic",
   "attributes": {
    "poles": "3P",
    "tripUnit": "Thermal-magnetic",
    "deviceShortName": "GV2ME"
   },
   "parameters": [
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "settingCurrentMin",
     "value": 6,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "settingCurrentMax",
     "value": 10,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "magneticTripCurrent",
     "value": 149,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 100,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 230,
       "unit": "V"
      },
      "voltageMax": {
       "value": 240,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 100,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 400,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 15,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 10,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 500,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ultimateBreakingCapacity",
     "value": 3,
     "unit": "kA",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 690,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacityRatio",
     "value": 100,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "voltageMin": {
       "value": 400,
       "unit": "V"
      },
      "voltageMax": {
       "value": 415,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacityRatio",
     "value": 75,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 690,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedImpulseVoltage",
     "value": 6,
     "unit": "kV",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "powerLossPerPole",
     "value": 2.5,
     "unit": "W",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMin",
     "value": -20,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me14",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMax",
     "value": 60,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-gv2me14",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacityRatio",
     "value": 100,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "serviceBreakingCapacityRatio",
     "value": 100,
     "unit": "%",
     "basis": "input",
     "conditions": {
      "voltage": {
       "value": 500,
       "unit": "V"
      },
      "standard": {
       "text": "IEC 60947-2"
      }
     },
     "source": {
      "id": "src-se-gv2me14",
      "table": "Complementary"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-lad9v2",
   "family": "fam-tesys-lad9",
   "orderCode": "LAD9V2",
   "name": "Mechanical interlock for TeSys D contactors LC1D09...D38",
   "attributes": {
    "interlockingType": "Mechanical",
    "electricalCircuitType": "Reversing, changeover",
    "productCompatibility": "LC1D09, LC1D12, LC1D18, LC1D25, LC1D32, LC1D38, LC1DT20, LC1DT25, LC1DT32, LC1DT40"
   },
   "parameters": []
  },
  {
   "id": "itm-ladn11",
   "family": "fam-tesys-deca-ladn",
   "orderCode": "LADN11",
   "name": "TeSys D auxiliary contact block 1 NO + 1 NC, front mounting",
   "attributes": {
    "contacts": "1 NO + 1 NC",
    "deviceShortName": "LADN"
   },
   "parameters": [
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      }
     },
     "source": {
      "id": "src-se-ladn11",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 6,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-15"
      },
      "voltage": {
       "value": 120,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-ladn11",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 1.04,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-15"
      },
      "voltage": {
       "value": 690,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-ladn11",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedInsulationVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "standard": {
       "text": "IEC 60947-5-1"
      }
     },
     "source": {
      "id": "src-se-ladn11",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMin",
     "value": -5,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-ladn11",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMax",
     "value": 60,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-ladn11",
      "table": "Environment"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-lc1d09b7",
   "family": "fam-tesys-deca-lc1d",
   "orderCode": "LC1D09B7",
   "name": "TeSys D contactor 3P (3 NO), AC-3 <= 440 V 9 A, 24 V AC 50/60 Hz coil",
   "variant": {
    "base": "LC1D09",
    "label": "24 V AC 50/60 Hz coil"
   },
   "attributes": {
    "poles": "3P",
    "auxiliaryContacts": "1 NO + 1 NC",
    "deviceShortName": "LC1D"
   },
   "parameters": [
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 9,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 25,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-1"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "controlVoltage",
     "value": 24,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "frequency": {
       "text": "50/60 Hz"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 2.2,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 230,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 4,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 400,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 4,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 415,
       "unit": "V"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 5.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltage": {
       "value": 500,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 5.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 660,
       "unit": "V"
      },
      "voltageMax": {
       "value": 690,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedInsulationVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "circuit": {
       "text": "power"
      },
      "standard": {
       "text": "IEC 60947-4-1"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedImpulseVoltage",
     "value": 6,
     "unit": "kV",
     "basis": "input",
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "powerLossPerPole",
     "value": 0.2,
     "unit": "W",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      }
     },
     "source": {
      "id": "src-se-lc1d09b7",
      "table": "Complementary"
     },
     "status": "confirmed"
    }
   ],
   "accessories": [
    {
     "item": "itm-ladn11",
     "role": "front-mounted auxiliary contact block"
    },
    {
     "item": "itm-lad9v2",
     "role": "mechanical-interlock",
     "note": "LAD9V2 product page, Main: product compatibility LC1D09...LC1D38, electrical circuit type reversing/changeover."
    }
   ]
  },
  {
   "id": "itm-lc1d09p7",
   "family": "fam-tesys-deca-lc1d",
   "orderCode": "LC1D09P7",
   "name": "TeSys D contactor 3P (3 NO), AC-3 <= 440 V 9 A, 230 V AC 50/60 Hz coil",
   "variant": {
    "base": "LC1D09",
    "label": "230 V AC 50/60 Hz coil"
   },
   "attributes": {
    "poles": "3P",
    "auxiliaryContacts": "1 NO + 1 NC",
    "deviceShortName": "LC1D"
   },
   "parameters": [
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 9,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 25,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-1"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "controlVoltage",
     "value": 230,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "frequency": {
       "text": "50/60 Hz"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 2.2,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 230,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 4,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 400,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 4,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 415,
       "unit": "V"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 5.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltage": {
       "value": 500,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 5.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 660,
       "unit": "V"
      },
      "voltageMax": {
       "value": 690,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedInsulationVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "circuit": {
       "text": "power"
      },
      "standard": {
       "text": "IEC 60947-4-1"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedImpulseVoltage",
     "value": 6,
     "unit": "kV",
     "basis": "input",
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "powerLossPerPole",
     "value": 0.2,
     "unit": "W",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      }
     },
     "source": {
      "id": "src-se-lc1d09p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    }
   ],
   "accessories": [
    {
     "item": "itm-ladn11",
     "role": "front-mounted auxiliary contact block"
    },
    {
     "item": "itm-lad9v2",
     "role": "mechanical-interlock",
     "note": "LAD9V2 product page, Main: product compatibility LC1D09...LC1D38, electrical circuit type reversing/changeover."
    }
   ]
  },
  {
   "id": "itm-lc1d12p7",
   "family": "fam-tesys-deca-lc1d",
   "orderCode": "LC1D12P7",
   "name": "TeSys D contactor 3P (3 NO), AC-3 <= 440 V 12 A, 230 V AC 50/60 Hz coil",
   "variant": {
    "base": "LC1D12",
    "label": "230 V AC 50/60 Hz coil"
   },
   "attributes": {
    "poles": "3P",
    "auxiliaryContacts": "1 NO + 1 NC",
    "deviceShortName": "LC1D"
   },
   "parameters": [
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 12,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 25,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-1"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "controlVoltage",
     "value": 230,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "frequency": {
       "text": "50/60 Hz"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 3,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 230,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 5.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 400,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 5.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 415,
       "unit": "V"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 7.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltage": {
       "value": 500,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 7.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 660,
       "unit": "V"
      },
      "voltageMax": {
       "value": 690,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedInsulationVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "circuit": {
       "text": "power"
      },
      "standard": {
       "text": "IEC 60947-4-1"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedImpulseVoltage",
     "value": 6,
     "unit": "kV",
     "basis": "input",
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "powerLossPerPole",
     "value": 0.36,
     "unit": "W",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      }
     },
     "source": {
      "id": "src-se-lc1d12p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    }
   ],
   "accessories": [
    {
     "item": "itm-ladn11",
     "role": "front-mounted auxiliary contact block"
    },
    {
     "item": "itm-lad9v2",
     "role": "mechanical-interlock",
     "note": "LAD9V2 product page, Main: product compatibility LC1D09...LC1D38, electrical circuit type reversing/changeover."
    }
   ]
  },
  {
   "id": "itm-lc1d18p7",
   "family": "fam-tesys-deca-lc1d",
   "orderCode": "LC1D18P7",
   "name": "TeSys D contactor 3P (3 NO), AC-3 <= 440 V 18 A, 230 V AC 50/60 Hz coil",
   "variant": {
    "base": "LC1D18",
    "label": "230 V AC 50/60 Hz coil"
   },
   "attributes": {
    "poles": "3P",
    "auxiliaryContacts": "1 NO + 1 NC",
    "deviceShortName": "LC1D"
   },
   "parameters": [
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 18,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 32,
     "unit": "A",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-1"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "controlVoltage",
     "value": 230,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "frequency": {
       "text": "50/60 Hz"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 4,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 220,
       "unit": "V"
      },
      "voltageMax": {
       "value": 230,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 7.5,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 380,
       "unit": "V"
      },
      "voltageMax": {
       "value": 400,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 9,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 415,
       "unit": "V"
      },
      "voltageMax": {
       "value": 440,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 10,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltage": {
       "value": 500,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedPower",
     "value": 10,
     "unit": "kW",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      },
      "voltageMin": {
       "value": 660,
       "unit": "V"
      },
      "voltageMax": {
       "value": 690,
       "unit": "V"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedInsulationVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "circuit": {
       "text": "power"
      },
      "standard": {
       "text": "IEC 60947-4-1"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedImpulseVoltage",
     "value": 6,
     "unit": "kV",
     "basis": "input",
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "powerLossPerPole",
     "value": 0.8,
     "unit": "W",
     "basis": "input",
     "conditions": {
      "utilisationCategory": {
       "text": "AC-3"
      }
     },
     "source": {
      "id": "src-se-lc1d18p7",
      "table": "Complementary"
     },
     "status": "confirmed"
    }
   ],
   "accessories": [
    {
     "item": "itm-ladn11",
     "role": "front-mounted auxiliary contact block"
    },
    {
     "item": "itm-lad9v2",
     "role": "mechanical-interlock",
     "note": "LAD9V2 product page, Main: product compatibility LC1D09...LC1D38, electrical circuit type reversing/changeover."
    }
   ]
  },
  {
   "id": "itm-lc1dfkp7",
   "family": "fam-tesys-d-capacitor",
   "orderCode": "LC1DFKP7",
   "name": "Capacitor contactor, TeSys D, 12.5 kVAR at 400 V/50 Hz, coil 230 V AC 50/60 Hz",
   "attributes": {
    "utilisationCategory": "AC-6b",
    "controlVoltage": "230 V AC 50/60 Hz",
    "currentLimitation": "front mounted early make poles and pre-wired damping resistors"
   },
   "parameters": [
    {
     "name": "reactivePowerMax",
     "value": 7,
     "unit": "kvar",
     "basis": "input",
     "note": "Reactive power rating 7 kvar at 230 V AC 50 Hz 60 °C",
     "source": {
      "id": "src-se-lc1dfkp7",
      "table": "Main"
     },
     "status": "confirmed",
     "conditions": {
      "voltage": {
       "value": 230,
       "unit": "V"
      },
      "frequency": {
       "value": 50,
       "unit": "Hz"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      }
     }
    },
    {
     "name": "reactivePowerMax",
     "value": 12.5,
     "unit": "kvar",
     "basis": "input",
     "note": "Reactive power rating 12.5 kvar at 400 V AC 50 Hz 60 °C",
     "source": {
      "id": "src-se-lc1dfkp7",
      "table": "Main"
     },
     "status": "confirmed",
     "conditions": {
      "voltage": {
       "value": 400,
       "unit": "V"
      },
      "frequency": {
       "value": 50,
       "unit": "Hz"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      }
     }
    },
    {
     "name": "reactivePowerMax",
     "value": 13,
     "unit": "kvar",
     "basis": "input",
     "note": "Reactive power rating 13 kvar at 440 V AC 50 Hz 60 °C",
     "source": {
      "id": "src-se-lc1dfkp7",
      "table": "Main"
     },
     "status": "confirmed",
     "conditions": {
      "voltage": {
       "value": 440,
       "unit": "V"
      },
      "frequency": {
       "value": 50,
       "unit": "Hz"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      }
     }
    },
    {
     "name": "reactivePowerMax",
     "value": 21,
     "unit": "kvar",
     "basis": "input",
     "note": "Reactive power rating 21 kvar at 690 V AC 50 Hz 60 °C",
     "source": {
      "id": "src-se-lc1dfkp7",
      "table": "Main"
     },
     "status": "confirmed",
     "conditions": {
      "voltage": {
       "value": 690,
       "unit": "V"
      },
      "frequency": {
       "value": 50,
       "unit": "Hz"
      },
      "ambientTemperatureMax": {
       "value": 60,
       "unit": "°C"
      }
     }
    },
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "note": "[Ue] rated operational voltage Power circuit: 690 V AC 50/60 Hz",
     "source": {
      "id": "src-se-lc1dfkp7",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "operatingRateMax",
     "value": 240,
     "unit": "1/h",
     "basis": "input",
     "note": "Maximum operating rate 240 cyc/h",
     "source": {
      "id": "src-se-lc1dfkp7",
      "table": "Main"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-lrd21",
   "family": "fam-tesys-lrd",
   "orderCode": "LRD21",
   "name": "TeSys LRD thermal overload relay 12...18 A, class 10A",
   "attributes": {
    "thermalOverloadClass": "Class 10A conforming to IEC 60947-4-1",
    "productCompatibility": "LC1D18, LC1D25, LC1D32, LC1D38",
    "deviceShortName": "LRD"
   },
   "parameters": [
    {
     "name": "settingCurrentMin",
     "value": 12,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-lrd21",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "settingCurrentMax",
     "value": 18,
     "unit": "A",
     "basis": "input",
     "source": {
      "id": "src-se-lrd21",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedVoltage",
     "value": 690,
     "unit": "V",
     "basis": "input",
     "conditions": {
      "currentKind": {
       "text": "AC"
      },
      "circuit": {
       "text": "power"
      }
     },
     "source": {
      "id": "src-se-lrd21",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMin",
     "value": -20,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-lrd21",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMax",
     "value": 60,
     "unit": "°C",
     "basis": "input",
     "source": {
      "id": "src-se-lrd21",
      "table": "Environment"
     },
     "status": "confirmed"
    },
    {
     "name": "tripTimeMin",
     "value": 2,
     "unit": "s",
     "basis": "input",
     "conditions": {
      "currentMultiple": {
       "value": 7.2,
       "unit": "1"
      },
      "thermalState": {
       "text": "cold"
      }
     },
     "source": {
      "id": "src-se-fa22893",
      "table": "Tripping Class Table, class 10A, normal tolerance"
     },
     "status": "confirmed"
    },
    {
     "name": "tripTimeMax",
     "value": 10,
     "unit": "s",
     "basis": "input",
     "conditions": {
      "currentMultiple": {
       "value": 7.2,
       "unit": "1"
      },
      "thermalState": {
       "text": "cold"
      }
     },
     "source": {
      "id": "src-se-fa22893",
      "table": "Tripping Class Table, class 10A, normal tolerance"
     },
     "status": "confirmed"
    }
   ]
  },
  {
   "id": "itm-lvr07125a40t",
   "family": "fam-lvr-detuned",
   "orderCode": "LVR07125A40T",
   "name": "Anti Harmonic detuned reactor 12.5kvar 190Hz (3.8) 7% 50Hz 400V",
   "attributes": {
    "tuningOrder": "3.8 - 190 Hz - 7 % - 50 Hz",
    "harmonicCurrentSpectrum": "3.7 % x I3, 38.2 % x I5, 13.6 % x I7, 4.9 % x I11"
   },
   "parameters": [
    {
     "name": "tuningFactor",
     "value": 7,
     "unit": "%",
     "basis": "input",
     "note": "Tuning order 3.8 - 190 Hz - 7 % - 50 Hz",
     "source": {
      "id": "src-se-lvr07125a40t",
      "table": "Main"
     },
     "status": "confirmed"
    },
    {
     "name": "reactivePower",
     "value": 12.5,
     "unit": "kvar",
     "basis": "input",
     "note": "Reactive power rating 12.5 kvar for 400 V AC 50 Hz",
     "source": {
      "id": "src-se-lvr07125a40t",
      "table": "Main"
     },
     "status": "confirmed",
     "conditions": {
      "voltage": {
       "value": 400,
       "unit": "V"
      },
      "frequency": {
       "value": 50,
       "unit": "Hz"
      }
     }
    },
    {
     "name": "inductance",
     "value": 2.987,
     "unit": "mH",
     "basis": "input",
     "note": "Value of inductance 2.987 mH",
     "source": {
      "id": "src-se-lvr07125a40t",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ratedCurrent",
     "value": 18,
     "unit": "A",
     "basis": "input",
     "note": "Fundamental current rating 18 A",
     "source": {
      "id": "src-se-lvr07125a40t",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "overcurrentRatio",
     "value": 1.2,
     "unit": "1",
     "basis": "input",
     "note": "[Imp] maximum permanent current 1.2 x I1",
     "source": {
      "id": "src-se-lvr07125a40t",
      "table": "Complementary"
     },
     "status": "confirmed"
    },
    {
     "name": "ambientTemperatureMax",
     "value": 55,
     "unit": "°C",
     "basis": "input",
     "note": "Ambient air temperature for operation 0...55 °C at <= 1000 m",
     "source": {
      "id": "src-se-lvr07125a40t",
      "table": "Environment"
     },
     "status": "confirmed",
     "conditions": {
      "altitudeMax": {
       "value": 1000,
       "unit": "m"
      }
     }
    }
   ]
  }
 ],
 "coordination": [
  {
   "id": "tbl-lc1d-fuse-type1",
   "title": "TeSys D contactor with gG fuses, coordination type 1",
   "kind": "fuse coordination type 1",
   "conditions": {
    "voltageMax": {
     "value": 690,
     "unit": "V"
    },
    "circuit": {
     "text": "power"
    }
   },
   "entries": [
    {
     "items": [
      "itm-lc1d09p7"
     ],
     "parameters": [
      {
       "name": "fuseRating",
       "value": 25,
       "unit": "A",
       "basis": "input",
       "conditions": {
        "fuseClass": {
         "text": "gG"
        }
       },
       "source": {
        "id": "src-se-lc1d09p7",
        "table": "Complementary"
       },
       "status": "confirmed"
      }
     ],
     "note": "Associated fuse rating, 25 A gG at <= 690 V coordination type 1 for power circuit"
    },
    {
     "items": [
      "itm-lc1d09b7"
     ],
     "parameters": [
      {
       "name": "fuseRating",
       "value": 25,
       "unit": "A",
       "basis": "input",
       "conditions": {
        "fuseClass": {
         "text": "gG"
        }
       },
       "source": {
        "id": "src-se-lc1d09b7",
        "table": "Complementary"
       },
       "status": "confirmed"
      }
     ],
     "note": "Associated fuse rating, 25 A gG at <= 690 V coordination type 1 for power circuit"
    },
    {
     "items": [
      "itm-lc1d12p7"
     ],
     "parameters": [
      {
       "name": "fuseRating",
       "value": 40,
       "unit": "A",
       "basis": "input",
       "conditions": {
        "fuseClass": {
         "text": "gG"
        }
       },
       "source": {
        "id": "src-se-lc1d12p7",
        "table": "Complementary"
       },
       "status": "confirmed"
      }
     ],
     "note": "Associated fuse rating, 40 A gG at <= 690 V coordination type 1 for power circuit"
    },
    {
     "items": [
      "itm-lc1d18p7"
     ],
     "parameters": [
      {
       "name": "fuseRating",
       "value": 50,
       "unit": "A",
       "basis": "input",
       "conditions": {
        "fuseClass": {
         "text": "gG"
        }
       },
       "source": {
        "id": "src-se-lc1d18p7",
        "table": "Complementary"
       },
       "status": "confirmed"
      }
     ],
     "note": "Associated fuse rating, 50 A gG at <= 690 V coordination type 1 for power circuit"
    }
   ]
  },
  {
   "id": "tbl-lc1d-fuse-type2",
   "title": "TeSys D contactor with gG fuses, coordination type 2",
   "kind": "fuse coordination type 2",
   "conditions": {
    "voltageMax": {
     "value": 690,
     "unit": "V"
    },
    "circuit": {
     "text": "power"
    }
   },
   "entries": [
    {
     "items": [
      "itm-lc1d09p7"
     ],
     "parameters": [
      {
       "name": "fuseRating",
       "value": 20,
       "unit": "A",
       "basis": "input",
       "conditions": {
        "fuseClass": {
         "text": "gG"
        }
       },
       "source": {
        "id": "src-se-lc1d09p7",
        "table": "Complementary"
       },
       "status": "confirmed"
      }
     ],
     "note": "Associated fuse rating, 20 A gG at <= 690 V coordination type 2 for power circuit"
    },
    {
     "items": [
      "itm-lc1d09b7"
     ],
     "parameters": [
      {
       "name": "fuseRating",
       "value": 20,
       "unit": "A",
       "basis": "input",
       "conditions": {
        "fuseClass": {
         "text": "gG"
        }
       },
       "source": {
        "id": "src-se-lc1d09b7",
        "table": "Complementary"
       },
       "status": "confirmed"
      }
     ],
     "note": "Associated fuse rating, 20 A gG at <= 690 V coordination type 2 for power circuit"
    },
    {
     "items": [
      "itm-lc1d12p7"
     ],
     "parameters": [
      {
       "name": "fuseRating",
       "value": 25,
       "unit": "A",
       "basis": "input",
       "conditions": {
        "fuseClass": {
         "text": "gG"
        }
       },
       "source": {
        "id": "src-se-lc1d12p7",
        "table": "Complementary"
       },
       "status": "confirmed"
      }
     ],
     "note": "Associated fuse rating, 25 A gG at <= 690 V coordination type 2 for power circuit"
    },
    {
     "items": [
      "itm-lc1d18p7"
     ],
     "parameters": [
      {
       "name": "fuseRating",
       "value": 35,
       "unit": "A",
       "basis": "input",
       "conditions": {
        "fuseClass": {
         "text": "gG"
        }
       },
       "source": {
        "id": "src-se-lc1d18p7",
        "table": "Complementary"
       },
       "status": "confirmed"
      }
     ],
     "note": "Associated fuse rating, 35 A gG at <= 690 V coordination type 2 for power circuit"
    }
   ]
  }
 ]
}
```
