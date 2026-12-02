# Client OPC UA

Clientul OPC UA îi permite agentului să lucreze cu un PLC, un server SCADA sau un softPLC prin OPC UA. Listează endpointurile și certificatele serverului, parcurge nodurile de sub rădăcinile declarate de un profil, citește variabile cu tipul, starea și marcajele lor de timp, le înregistrează modificările în timp într-un CSV cu statistici, scrie o variabilă inscriptibilă în limitele ei cu o singură recitire și apelează o metodă declarată. Rezultatele ajung în `electrical-automation-results/<run-id>/` din workbench.

## De ce are nevoie

- **opcua-tool**: un script instalat de **Instalează dependențele** pe pagina pluginului.
- `lab/resources.json` în workbench (parametrul `lab-resources`): o intrare `opcua-server` cu aliasul și endpointul `opc.tcp://`. Secțiunea **Configurație** a paginii pluginului arată dacă fișierul este valid.
- Un profil în workbench care declară URI-ul aplicației serverului, politica și modul de securitate, certificatul fixat al serverului și fișierele certificatului și cheii clientului, precum și variabilele și metodele după URI-ul spațiului de nume, cu tipuri, unități, limite și efecte fizice. Un exemplu vine cu pluginul.

## Cum se folosește

- „Listează endpointurile lui skid și arată-mi amprentele certificatelor.” (skill `opcua-servers`)
- „Scrie un profil OPC UA pentru skidul de pompe din lista de taguri din docs/skid-tags.xlsx.” (skill `opcua-profiles`)
- „Parcurge obiectul pompei de pe skid.”
- „Citește viteza și starea de funcționare a pompei 1.”
- „Înregistrează nivelul rezervorului la fiecare secundă timp de două minute.”
- „Setează viteza pompei la 25 Hz și confirm-o.”

## Risc și aprobări

- Sigur, rulează fără întrebare: descrierea backendului și a unui profil și curățarea făcută de VERA.
- Citire dispozitiv: listarea endpointurilor, parcurgerea, citirea și urmărirea (nu se scrie nimic).
- Scriere dispozitiv: scrierea unei variabile și apelul unei metode. O variabilă sau o metodă cu efect fizic declarat (pornește un motor, deschide o vană) este folosită doar după ce agentul ți-a spus efectul.

În modurile Întreabă și Editare automată, VERA întreabă înainte de fiecare comandă de citire sau scriere pe dispozitiv.

## Limite

- Windows x64 și Linux x64. Verificat doar cu un server de test local; încă nu cu un server real.
- Doar identitate anonimă; autentificarea cu nume de utilizator sau certificat de utilizator nu este încă suportată. Cheia clientului este un fișier din workbench: nu o pune în controlul versiunilor.
- Un certificat nou al serverului nu este acceptat niciodată de la sine, iar un endpoint securizat lipsă nu este înlocuit cu unul mai slab.
- O scriere sau un apel de metodă se trimite o singură dată: când răspunsul se pierde, poate să fi fost aplicat și nu se repetă. O urmărire durează cel mult 3500 s.
- Referință: https://reference.opcfoundation.org/
