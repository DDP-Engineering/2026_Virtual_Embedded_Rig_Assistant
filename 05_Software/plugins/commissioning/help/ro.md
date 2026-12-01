# Punere în funcțiune (FAT/SAT)

Pluginul de punere în funcțiune îi permite agentului să ruleze teste de recepție în fabrică și pe șantier după un plan. Fiecare pas este legat de cerințe, aparate, borne, taguri I/O și de versiunile aplicației, documentației și HMI testate. Pașii automați rulează prin pluginul Modbus sau OPC UA, iar rezultatele lor se păstrează ca dovezi. Inspecțiile, măsurătorile și confirmările operatorului se înregistrează așa cum le declarați. Rezultatele ajung în `electrical-automation-results/<run-id>/` din workbench.

## De ce are nevoie

- **commissioning-tool**: un script instalat de **Instalează dependențele** pe pagina pluginului.
- Un plan și fișierele lui de intrare în workbench: lista I/O, identitatea aplicației și, opțional, lista de taguri HMI. Exemple vin cu pluginul.
- Pentru pașii automați: pluginul Modbus sau OPC UA, dispozitivele din `lab/resources.json` (parametrul `lab-resources`) și profilurile lor, ale căror puncte poartă tagurile I/O.

## Cum se folosește

- „Scrie un plan FAT pentru stația de pompare din lista I/O și cerințele din docs/.” (skill `commissioning-plans`)
- „Verifică planul și pornește rularea FAT.” (skill `commissioning-runs`)
- „Rulează pasul următor.”
- „Verificarea cablajului a trecut; înregistreaz-o ca inspector FAT.”
- „Scrie raportul FAT.”

## Risc și aprobări

- Fiecare comandă de punere în funcțiune este sigură: verifică planul, păstrează dosarul rulării și afișează comenzi pentru dispozitive, dar nu contactează niciun dispozitiv.
- Fiecare comandă pentru un dispozitiv rulează prin pluginul Modbus sau OPC UA și are nevoie de aprobarea acelui plugin. Înaintea unei scrieri cu efect fizic (pornește un motor, deschide un ventil), agentul vă spune efectul.
- Confirmările și semnările se înregistrează doar așa cum le declarați. Nu sunt semnături.

## Limite

- Un stimul scrie doar taguri software (comenzi și valori de consemn). Intrările și ieșirile nu sunt forțate niciodată.
- După o scriere al cărei răspuns s-a pierdut, punctul rămâne într-o stare necunoscută până la recitire. Nicio scriere nu se repetă de la sine și nimic nu repornește după Stop.
- Raportul nu este un certificat sau o declarație de conformitate. Neconformitățile deschise rămân vizibile.
- Verificat doar cu un simulator Modbus local. Încă nicio instalație sau PLC real.
