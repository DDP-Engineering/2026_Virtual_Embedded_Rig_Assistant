# Evaluarea modelelor pentru edge (ONNX)

Acest plugin îi permite agentului să verifice și să evalueze un clasificator de imagini ONNX pe procesorul calculatorului tău: ce conține modelul, dacă preprocesarea lui este corectă (pe exemple cu ieșiri cunoscute), cât de des acceptă un defect sau respinge o piesă bună pe un set de imagini etichetat, cât de repede rulează și cum se compară o versiune int8. Folosește aceleași seturi de imagini și rate de eroare ca pluginul Inspecție vizuală, deci un model poate fi comparat cu o rețetă. Rezultatele ajung în `vision-results/`.

## De ce are nevoie

- **edge-infer**, un script Python cu ONNX Runtime pe care VERA îl instalează singur cu **Instalează dependențele**.
- **Modelul** ca fișier `.onnx` de sine stătător și o **specificație a modelului** care spune cum devine o imagine intrarea modelului și ce înseamnă ieșirile lui.
- Pentru verificarea preprocesării: câteva imagini cu ieșirile pe care unealta ta de antrenare le-a produs pentru ele.
- Pentru ratele de eroare: un **fișier de set de date** care etichetează imaginile good sau defect și le împarte în tune și test.

## Cum îl folosești

Agentul folosește skill-ul `model-evaluation`.

- „Inspectează model.onnx și spune-mi intrările și ieșirile.”
- „Verifică specificația cu exemplele din examples.json.”
- „Rulează modelul o singură dată pe setul test din dataset.json și dă-mi rata de acceptare falsă.”
- „Compară rularea modelului cu rularea rețetei.”
- „Fă un benchmark al modelului cu un fir de execuție, apoi un candidat int8 și compară-le.”

## Risc și aprobări

- **Sigur** (rulează fără să întrebe): toate operațiile. Pluginul citește fișiere din workbench, rulează modelul pe CPU și scrie un dosar nou de rezultate; un candidat cuantizat este salvat acolo.

Nu antrenează nimic, nu descarcă nimic și nu comandă nicio cameră, mașină sau actuator.

## Limite

- Windows x64 și Linux x64; doar CPU (fără GPU sau NPU).
- Doar clasificatoare de imagini; modelele de detecție și segmentare nu sunt încă suportate.
- Modelele care țin ponderile în fișiere separate sau folosesc operatori personalizați sunt refuzate.
- Un benchmark descrie acest calculator, nu un Raspberry Pi sau alt dispozitiv țintă.
