"""Rebuild the supplementary Dyntaxa index for Växtsök."""
import argparse
import csv
import io
import json
import os
import time
import urllib.error
import urllib.request
import zipfile
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path

from update_data import ROOT, REDLIST_URL, NORDIC_URL, VALID_CODES, source_bytes, spreadsheet_rows, numeric_value, as_id, taxon_key

DATASET = "de8934f4-a136-481c-a87a-b0b202b80a31"
TARGET = ROOT / "data/dyntaxa-search.json"


def download_dyntaxa():
    registry = json.loads(source_bytes(None, f"https://api.gbif.org/v1/dataset/{DATASET}"))
    url = next(item["url"] for item in registry["endpoints"] if item["type"] == "DWC_ARCHIVE")
    return source_bytes(None, url)


def archive_rows(archive, name):
    with archive.open(name) as stream:
        yield from csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig"), delimiter="\t")


def taxonomy(blob, legacy):
    taxa = {}
    aliases = defaultdict(set)
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        version = "-".join(f"{n:02}" for n in archive.getinfo("Taxon.csv").date_time[:3])
        for r in archive_rows(archive, "Taxon.csv"):
            if r["kingdom"] != "Plantae":
                continue
            key = r["acceptedNameUsageID"].split(":")[-1]
            if r["taxonomicStatus"] == "synonym":
                aliases[key].add(r["scientificName"])
            elif r["taxonomicStatus"] == "accepted" and (r["taxonRank"] == "species" or key in legacy):
                taxa[key] = {"name": r["scientificName"], "family": r["family"], "rank": r["taxonRank"]}
        for key, r in taxa.items():
            synonyms = sorted(aliases[key] - {r["name"]})
            if synonyms:
                r["synonyms"] = synonyms
        for r in archive_rows(archive, "VernacularName.csv"):
            record = taxa.get(r["taxonId"].split(":")[-1])
            if record and r["language"] == "sv":
                if r["isPreferredName"] == "true":
                    record["sv"] = r["vernacularName"]
                else:
                    record.setdefault("svAliases", []).append(r["vernacularName"])
    if len(taxa) < 10000:
        raise ValueError("Ofullständig Dyntaxa-export")
    return taxa, version


def nordic_records(blob, taxa):
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        names = defaultdict(set)
        names_to_resolve = defaultdict(set)
        accepted_names = {key: {taxon_key(n) for n in [rec["name"], *rec.get("synonyms", [])]}
                          for key, rec in taxa.items()}
        for row in spreadsheet_rows(z, "NordicTraits_metadata_species_V1.xlsx"):
            key = as_id(row["SE_Id"])
            aliases = {taxon_key(n) for n in (row["species"], row["SE_species"]) if n}
            if aliases & accepted_names.get(key, set()):
                names[key].add(row["species"])
            else:
                for name in (row["species"], row["SE_species"]):
                    if name:
                        names_to_resolve[taxon_key(name)].add(row["species"])
        definitions = spreadsheet_rows(z, "NordicTraits_metadata_traits_V1.xlsx")
        mapping = {k: {"species": next(iter(v)), "method": "dyntaxa_id"} for k,v in names.items() if len(v)==1}
        owners = defaultdict(set)
        for key, record in taxa.items():
            for name in [record["name"], *record.get("synonyms", [])]:
                owners[taxon_key(name)].add(key)
        for key, record in taxa.items():
            if key in names:
                continue
            candidates = set()
            for name in [record["name"], *record.get("synonyms", [])]:
                alias = taxon_key(name)
                if len(owners[alias]) == 1:
                    candidates.update(names_to_resolve.get(alias, ()))
            if len(candidates) == 1:
                mapping[key] = {"species": candidates.pop(), "method": "exact_name_or_documented_synonym"}
        selected = {v["species"] for v in mapping.values()}
        species = {}
        for r in csv.DictReader(io.StringIO(z.read("NordicTraits_wide_V1.csv").decode("utf-8-sig"))):
            if r["species"] in selected:
                species[r["species"]] = {"values": {d["Trait"]: numeric_value(r[d["Trait"]], d["Data type"]) for d in definitions}, "imputed":[]}
        for r in csv.DictReader(io.StringIO(z.read("NordicTraits_long_V1.csv").decode("utf-8-sig"))):
            if r["species"] in species and r["imputed"] == "TRUE":
                species[r["species"]]["imputed"].append(r["trait_name"])
    return {k:v for k,v in mapping.items() if v["species"] in species}, species


class PlainText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def artfakta_details(ids, secret):
    out = {}
    for start in range(0,len(ids),40):
        group = ids[start:start+40]
        url = "https://api.artdatabanken.se/information/v1/speciesdataservice/v1/speciesdata?taxa=" + ",".join(group)
        request = urllib.request.Request(url, headers={"Ocp-Apim-Subscription-Key":secret,"X-Api-Version":"1.5"})
        for attempt in range(5):
            try:
                with urllib.request.urlopen(request, timeout=120) as response:
                    rows = json.load(response)
                break
            except urllib.error.HTTPError as error:
                if error.code not in (429, 500, 502, 503, 504) or attempt == 4:
                    raise
                delay = error.headers.get("Retry-After", "")
                time.sleep(int(delay) if delay.isdigit() else 2 ** (attempt + 1))
        if not isinstance(rows, list):
            raise ValueError("Oväntat svar från Artfakta")
        for r in rows:
            key = str(r["taxonId"])
            if key not in group:
                raise ValueError("Oväntat taxon i Artfaktas svar")
            data = r.get("speciesData") or {}
            info = {}
            for field,label in [("biotopes","Biotoper"),("substrateInformation","Substrat"),("landscapeTypes","Landskapstyper")]:
                values = [item["name"] for item in data.get(field) or [] if item.get("name")]
                if values:
                    info[label] = ", ".join(dict.fromkeys(values))
            for field,label in [("ecology","Ekologi"),("characteristic","Kännetecken"),("spreadAndStatus","Utbredning och status")]:
                value = (data.get("speciesFactText") or {}).get(field)
                if isinstance(value,str) and value.strip():
                    parser = PlainText()
                    parser.feed(value)
                    info[label] = " ".join(" ".join(parser.parts).split())
            if info:
                out[key] = info
        time.sleep(0.5)
    if not out:
        raise ValueError("Artfakta svarade utan artuppgifter. Den tidigare katalogen behålls.")
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("dwca","redlist","nordic"):
        parser.add_argument("--"+name,type=Path)
    args = parser.parse_args()
    with (ROOT / "vaxtdata.csv").open() as f:
        legacy = {row["Dyntaxa ID number"] for row in csv.DictReader(f)}
    taxa, version = taxonomy(args.dwca.read_bytes() if args.dwca else download_dyntaxa(), legacy)
    red = {}
    for row in csv.DictReader(io.StringIO(source_bytes(args.redlist, REDLIST_URL).decode("utf-8-sig")),delimiter=";"):
        key = row["TaxonId"]
        if key not in taxa:
            continue
        category = row["Kategori"].strip()
        if category[:2] in VALID_CODES:
            criteria = row["Kriterium"].strip()
            red[key] = {"category":category[:2],"categoryRaw":category,"criteria":criteria if criteria not in ("no data","n/a") else ""}
        for col, field in [("Kriteriedokumentation","assessment"),("Svensk_förekomst","occurrence"),("Invandringshistoria","origin")]:
            value = row[col].strip()
            if value and value not in ("n/a","no data"):
                taxa[key][field] = value
    if len(red) < 10000:
        raise ValueError("Ofullständigt rödlisteunderlag")
    for filename in ("Fridlysta_arter.csv","Typiska_arter.csv"):
        with (ROOT / filename).open(encoding="utf-8-sig") as f:
            for row in csv.DictReader(f,delimiter=";"):
                key = row["Taxon id"]
                if key in taxa and row["Landskapstyp"]:
                    taxa[key]["landscape"] = row["Landskapstyp"]
    mapping, species = nordic_records(source_bytes(args.nordic, NORDIC_URL), taxa)
    existing = json.loads((ROOT / "data/nordictraits-v1.json").read_text())
    mapping = {k:v for k,v in mapping.items() if k not in existing["taxa"]}
    used = {v["species"] for v in mapping.values()}
    species = {k:v for k,v in species.items() if k in used and k not in existing["species"]}
    previous = json.loads(TARGET.read_text()) if TARGET.exists() else {}
    secret = os.environ.get("ARTFAKTA_API_KEY")
    detail = artfakta_details(sorted(taxa),secret) if secret else previous.get("artfakta",{})
    out = {"source":{"name":"SLU Artdatabanken – Dyntaxa","date":version,"url":"https://doi.org/10.15468/j43wfc"},
           "taxa":taxa,"redlist":red,"mapping":mapping,"species":species,"artfakta":detail}
    temporary = TARGET.with_suffix(".tmp")
    temporary.write_text(json.dumps(out,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    temporary.replace(TARGET)
    print(f"{len(taxa)} taxa, {len(taxa.keys()-legacy)} nya, {len(red)} bedömningar, {len(mapping)} nya traitkopplingar")

if __name__ == "__main__":
    main()
