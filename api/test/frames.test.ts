import { describe, expect, it } from "vitest";
import { parseSqlFrame } from "../src/frames.js";

describe("parseSqlFrame", () => {
  it("recognises execution and prepare frames and strips the extension's ellipsis", () => {
    expect(parseSqlFrame("SQL: SELECT 1")).toEqual({ prepare: false, prefix: "SELECT 1", cut: false });
    expect(parseSqlFrame("SQL prepare: INSERT INTO t VALUES (?)")).toEqual({ prepare: true, prefix: "INSERT INTO t VALUES (?)", cut: false });
    expect(parseSqlFrame("SQL: SELECT `a`.`b` FROM `a` WHERE `a`.`c` = ? AND …")).toMatchObject({ prefix: "SELECT `a`.`b` FROM `a` WHERE `a`.`c` = ? AND ", cut: true });
  });
  it("ignores PHP functions, even ones named like SQL", () => {
    expect(parseSqlFrame("PDOStatement::execute")).toBeNull();
    expect(parseSqlFrame("SQLite3::query")).toBeNull();
    expect(parseSqlFrame("compile: /var/www/a.php")).toBeNull();
  });
});
