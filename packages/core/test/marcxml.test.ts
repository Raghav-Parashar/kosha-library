import { describe, expect, it } from "vitest";
import { fromMarcXml } from "../src/marc";

const record = (isbn: string, title: string) => `
<zs:recordData><record xmlns="http://www.loc.gov/MARC21/slim">
  <leader>01455cam a2200361 i 4500</leader>
  <controlfield tag="008">210730s2022    maua     b    001 0 eng  </controlfield>
  <datafield tag="020" ind1=" " ind2=" "><subfield code="a">${isbn} (pbk.)</subfield></datafield>
  <datafield tag="082" ind1="0" ind2="0"><subfield code="a">005.13</subfield><subfield code="2">23</subfield></datafield>
  <datafield tag="100" ind1="1" ind2=" "><subfield code="a">Cormen, Thomas H.,</subfield><subfield code="e">author.</subfield></datafield>
  <datafield tag="245" ind1="1" ind2="0"><subfield code="a">${title} /</subfield></datafield>
  <datafield tag="264" ind1=" " ind2="1"><subfield code="b">Simon &amp; Schuster,</subfield><subfield code="c">[2022]</subfield></datafield>
  <datafield tag="300" ind1=" " ind2=" "><subfield code="a">xx, 1291 pages :</subfield></datafield>
  <datafield tag="650" ind1=" " ind2="0"><subfield code="a">Computer algorithms.</subfield></datafield>
</record></zs:recordData>`;

describe("fromMarcXml", () => {
  it("reads the record with the ISBN asked for", () => {
    const xml =
      record("0470128720", "Operating system concepts") +
      record("026204630X", "Algorithms &#38; more");
    expect(fromMarcXml(xml, "9780262046305")).toMatchObject({
      title: "Algorithms & more",
      authors: ["Thomas H. Cormen"],
      publisher: "Simon & Schuster",
      year: 2022,
      pages: 1291,
      subjects: ["Computer algorithms"],
      language: "en",
      callNumberClass: "005.13",
    });
  });

  it("refuses another book sent in its place, and anything that isn't a record", () => {
    const wrong = record("0470128720", "Operating system concepts");
    expect(fromMarcXml(wrong, "9780262046305")).toBeNull();
    expect(fromMarcXml("<html>No Connections", "9780262046305")).toBeNull();
    expect(fromMarcXml("", "9780262046305")).toBeNull();
  });
});
