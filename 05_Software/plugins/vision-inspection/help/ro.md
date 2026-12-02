# Inspecție vizuală

Acest plugin îi permite agentului să inspecteze piese în imagini de cameră cu o rețetă: zone de interes, cum se găsesc obiectele în ele și o regulă pentru fiecare măsurătoare - arie, număr, diametru, unghi, poziție, distanță sau nivel mediu de gri. Cu o calibrare a camerei și o imagine de referință cu o tablă de șah pe fixture, măsurătorile sunt în milimetri pe planul fixture-ului. Fiecare criteriu este trecut, picat sau necunoscut, iar necunoscut nu este niciodată socotit trecut. Pe un set de imagini etichetat raportează matricea de confuzie și ratele de acceptare falsă și respingere falsă cu intervale de 95 %. Rezultatele ajung în `vision-results/`.

## De ce are nevoie

- **vision-inspect**, un script Python cu OpenCV pe care VERA îl instalează singur cu **Instalează dependențele**.
- **Imagini** ale pieselor, din fișiere sau dintr-o captură a pluginului vision-camera.
- Pentru milimetri: o **calibrare** a camerei (pluginul vision-camera) și o **imagine de referință** cu o tablă de șah așezată pe fixture, făcută cu aceeași cameră fixă.
- Pentru ratele de eroare: un **fișier de set de date** care etichetează fiecare imagine good sau defect și o pune în setul tune sau test.

## Cum îl folosești

Agentul folosește skill-ul `visual-inspection`.

- „Scrie o rețetă care verifică cele patru găuri de 8 mm ale plăcii din imaginea a.png.”
- „Verifică rețeta, apoi evalueaz-o pe good.png și bad.png și arată-mi overlay-ul.”
- „Evaluează rețeta pe imaginile tune din dataset.json.”
- „Acum evaluează o singură dată setul test și dă-mi rata de acceptare falsă.”
- „Compară cele două rulări ale rețetelor.”

## Risc și aprobări

- **Sigur** (rulează fără să întrebe): toate operațiile. Pluginul doar citește imagini și fișiere din workbench și scrie un dosar nou de rezultate.

Nu comandă nicio cameră, mașină, ejector sau actuator.

## Limite

- Windows x64 și Linux x64.
- Măsurătorile sunt pe un singur plan: fără înălțime sau adâncime. O piesă care nu stă plat pe fixture este măsurată greșit.
- Precizia depinde de scara pixelului; verific-o pe piese de dimensiune cunoscută.
- Dacă imaginile de test sunt evaluate din nou după ce rețeta a fost schimbată, rezultatul este marcat `test-reused`: acele cifre nu mai sunt independente.
- Nu sunt incluse: modele antrenate (planificate într-un plugin separat), verificări de culoare și acțiuni ale mașinii pe baza verdictului.
