# Utökat Växtsök

Packa upp zip-filen och placera filerna i roten av **linussoderquist/vaxtlista** på den gren som publiceras med GitHub Pages. Behåll mappstrukturen. Ersätt `script.js` och `planner.js`. Den färdigbyggda filen `data/dyntaxa-search.json` gör att sökningen fungerar direkt, även utan API-nyckel.

Prova att söka på **nubbfibbla** och öppna det avancerade läget för att se rödlistebedömningen. Prova **munkhätta** för en tillagd art med NordicTraits. Svenska alternativa namn och vetenskapliga synonymer leder till samma taxon. En växt kan läggas till i Växtval från sökresultatet.

## Vad ingår?

Dyntaxa bestämmer vilka arter som är sökbara. Bygget tar med accepterade arter i växtriket Plantae enligt Dyntaxa, även när de saknar dokumenterad förekomst i Sverige. Den ursprungliga växtlistans underarter, andra taxon och plantskoleposter finns också kvar. Sökningen visar uppgifter för valt taxon när de finns i underlaget.

- Taxonomi och namn hämtas från [Dyntaxa via GBIF](https://doi.org/10.15468/j43wfc).
- Kategori, kriterier, bedömningstext, invandringshistoria och svensk förekomst kommer från [Rödlista 2025, SLU Artdatabanken](https://api.researchdata.se/dataset/2026-64/1/file/data/Rodlistearbete_2025.csv). NA och NE behåller källans beteckningar.
- Funktionella egenskaper kommer från [NordicTraits V1](https://github.com/poniitty/NordicTraits). Nya kopplingar kontrolleras mot vetenskapliga namn eller dokumenterade synonymer.
- Riskklass, invasivlistning och spridningsvägar använder sajtens befintliga underlag. Saknad klassning ger ingen slutsats om invasivitet. Landskapstyper hämtas även från sajtens Artfakta-utdrag.

## Uppdatera registret

Lägg även in `.github/workflows/update-plant-catalog.yml`. I GitHubs webbgränssnitt kan du skapa den med **Add file → Create new file** och ange hela sökvägen om mappen inte syns efter uppackning. Under fliken **Actions → Uppdatera Växtsök → Run workflow** kan du testa en körning. Arbetsflödet körs även den första varje månad, sparar en ändrad datafil och begär ett Pages-bygge vid publicering från gren. Vid egen Pages-workflow används projektets ordinarie publiceringsrutin.

För kompletterande arttexter, biotoper och substrat kan du registrera en nyckel för [Artfakta – Species Information API](https://api-portal.artdatabanken.se/) som repository secret med namnet `ARTFAKTA_API_KEY` i **Settings → Secrets and variables → Actions**. Kör sedan arbetsflödet. Nyckeln används bara vid bygget. Den levererade katalogen innehåller öppna utdrag och en direktlänk till varje taxon i Artfakta.

För att bygga lokalt behövs Python 3 och openpyxl. Kör `python scripts/build_search_catalog.py` från projektroten. För ett reproducerbart bygge kan du ange källfiler med `--dwca`, `--redlist` och `--nordic`. NordicTraits V1 och bedömningsåret 2025 är versionsbundna i det befintliga skriptet `scripts/update_data.py`. Nya upplagor kräver en medveten uppdatering.
