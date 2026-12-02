# Modbus (RTU și TCP)

Modbus îi permite agentului să citească și să scrie un PLC, un convertizor de frecvență, un contor de energie sau un senzor prin Modbus TCP sau Modbus RTU. Identifică dispozitivul, citește punctele pe care le declară un profil, le înregistrează în timp într-un CSV cu statistici, compară două rulări în limitele toleranțelor și scrie un punct inscriptibil în limitele lui, cu recitire. Rezultatele ajung în `electrical-automation-results/<run-id>/` din workbench.

## De ce are nevoie

- **modbus-tool**: un script instalat de **Instalează dependențele** pe pagina pluginului.
- `lab/resources.json` în workbench (parametrul `lab-resources`): o intrare `modbus-device` cu aliasul, transportul (`tcp` cu host și port, sau `rtu` cu port serial, viteză, paritate și biți de stop) și unitatea; o identitate așteptată (producător, produs, revizie) este opțională și recomandată. Secțiunea **Configurație** a paginii pluginului arată dacă fișierul este valid.
- Un profil în workbench care numește punctele dispozitivului: tabelul, adresa cu baza de adresare a documentației, tipul, ordinea octeților și a cuvintelor, scalarea, unitatea, iar pentru punctele inscriptibile limitele și efectul fizic. Un exemplu vine cu pluginul.

## Cum se folosește

- „Identifică dispozitivul vfd.” (skill `modbus-devices`)
- „Scrie un profil Modbus pentru acest convertizor din tabelul de registre din docs/vfd-manual.pdf.” (skill `modbus-profiles`)
- „Citește frecvența și curentul de ieșire ale vfd.”
- „Înregistrează puterea de ieșire la fiecare 500 ms timp de un minut.”
- „Compară această înregistrare cu cea de ieri.”
- „Setează referința de viteză la 25 Hz și confirm-o.”

## Risc și aprobări

- Sigur, rulează fără întrebare: descrierea backendului și a unui profil, compararea a două rulări și curățarea făcută de VERA.
- Citire dispozitiv: identificarea dispozitivului, citirea și înregistrarea punctelor (doar cereri de citire).
- Scriere dispozitiv: scrierea unui punct și citirea registrelor care se șterg la citire. Un punct cu efect fizic declarat (pornește un motor, deschide o vană) este scris doar după ce agentul ți-a spus efectul.

În modurile Întreabă și Editare automată, VERA întreabă înainte de fiecare comandă de citire sau scriere pe dispozitiv.

## Limite

- Windows x64 și Linux x64. Verificat doar cu un dispozitiv simulat; încă nu cu un dispozitiv real.
- Doar codurile de funcție 1, 2, 3, 4, 5, 6, 16 și 43/14; fără broadcast, fără scanare de adrese sau unități, fără cadre brute. Modbus ASCII, UDP și TLS nu sunt suportate.
- O scriere se trimite o singură dată: când răspunsul ei se pierde, poate fi fost aplicată și nu se repetă. O înregistrare durează cel mult 3500 s și 10000 de cicluri.
- Referință: https://pymodbus.readthedocs.io/en/v3.16.2/
