import { describe, expect, it } from "vitest";
import { sameAuthor, sameTitle, sameWork, workBucket } from "../../src/shared/work-identity.js";

const piranesi = { title: "Piranesi", authors: ["Susanna Clarke"] };

describe("sameAuthor", () => {
  it("accepts initials and the catalog's surname-first form", () => {
    expect(sameAuthor("S. Clarke", "Susanna Clarke")).toBe(true);
    expect(sameAuthor("Clarke, Susanna", "Susanna Clarke")).toBe(true);
    expect(sameAuthor("J.R.R. Tolkien", "J. R. R. Tolkien")).toBe(true);
    expect(sameAuthor("J. R. R. Tolkien", "John Ronald Reuel Tolkien")).toBe(true);
    expect(sameAuthor("Ursula K. Le Guin", "Ursula Kroeber Le Guin")).toBe(true);
    expect(sameAuthor("Martin Luther King Jr.", "Martin Luther King")).toBe(true);
  });

  it("rejects misspellings, other people and dropped names", () => {
    expect(sameAuthor("Susana Clarke", "Susanna Clarke")).toBe(false);
    expect(sameAuthor("Susanna Clark", "Susanna Clarke")).toBe(false);
    expect(sameAuthor("Simon Clarke", "Susanna Clarke")).toBe(false);
    expect(sameAuthor("T. Clarke", "Susanna Clarke")).toBe(false);
    expect(sameAuthor("Ursula Le Guin", "Ursula K. Le Guin")).toBe(false);
  });
});

describe("sameTitle", () => {
  it("expands abbreviations on both sides and ignores case, punctuation and a leading article", () => {
    expect(sameTitle({ title: "Dr. Sleep", authors: [] }, { title: "Doctor Sleep", authors: [] })).toBe(true);
    expect(sameTitle({ title: "The Hobbit", authors: [] }, { title: "Hobbit", authors: [] })).toBe(true);
  });

  it("lets one side drop a subtitle, written in the title or kept apart", () => {
    expect(sameTitle({ title: "Piranesi: A Novel", authors: [] }, piranesi)).toBe(true);
    expect(sameTitle(piranesi, { ...piranesi, subtitle: "A Novel" })).toBe(true);
    expect(sameTitle({ title: "Piranesi: A Novel", authors: [] }, { ...piranesi, subtitle: "A Novel" })).toBe(true);
    expect(sameTitle({ title: "Dr. Sleep", authors: [] }, { title: "Doctor Sleep: A Novel", authors: [] })).toBe(true);
  });

  it("rejects misspellings and two different subtitles", () => {
    expect(sameTitle({ title: "Piranesy", authors: [] }, piranesi)).toBe(false);
    expect(sameTitle({ title: "Piranesy: A Novel", authors: [] }, piranesi)).toBe(false);
    expect(
      sameTitle(
        { title: "Mistborn: The Final Empire", authors: [] },
        { title: "Mistborn: Secret History", authors: [] },
      ),
    ).toBe(false);
  });
});

describe("sameWork", () => {
  it("needs both the title and an author to match", () => {
    expect(sameWork({ title: "Piranesi", authors: ["S. Clarke"] }, piranesi)).toBe(true);
    expect(sameWork({ title: "Jonathan Strange & Mr Norrell", authors: ["S. Clarke"] }, piranesi)).toBe(false);
    expect(sameWork({ title: "Piranesi", authors: [] }, piranesi)).toBe(false);
  });

  it("matches a first-author snapshot against a full author list", () => {
    const goodOmens = { title: "Good Omens", authors: ["Terry Pratchett", "Neil Gaiman"] };
    expect(sameWork({ title: "Good Omens", authors: ["Neil Gaiman"] }, goodOmens)).toBe(true);
    expect(sameWork({ title: "Good Omens", authors: ["Neil Gaiman", "Someone Else"] }, goodOmens)).toBe(false);
  });

  it("always gives two records of one work the same bucket", () => {
    expect(workBucket({ title: "Dr. Sleep", authors: ["Stephen King"] })).toBe(
      workBucket({ title: "Doctor Sleep", authors: ["S. King"] }),
    );
    expect(workBucket({ title: "Piranesi", authors: [] })).toBeUndefined();
  });
});
