'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

// DATABASE_PATH lets the file live on a mounted disk (e.g. Render's
// /var/data/data.sqlite). Falls back to the project folder for local dev.
const dbPath = process.env.DATABASE_PATH || path.join(__dirname, 'data.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS characters (
    character_id   INTEGER PRIMARY KEY,
    name           TEXT NOT NULL,
    access_token   TEXT NOT NULL,
    refresh_token  TEXT NOT NULL,
    token_expiry   INTEGER NOT NULL,
    skills_json    TEXT,
    total_sp       INTEGER,
    skills_updated INTEGER,
    linked_at      INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS fits (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    name              TEXT NOT NULL,
    ship              TEXT NOT NULL,
    eft               TEXT NOT NULL,
    requirements_json TEXT NOT NULL,   -- { "<skillId>": level, ... }
    created_by        INTEGER,
    created_at        INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS types_cache (
    type_id           INTEGER PRIMARY KEY,
    name              TEXT NOT NULL,
    requirements_json TEXT NOT NULL,   -- [ { skillId, level }, ... ]
    fetched_at        INTEGER NOT NULL
  );
`);

// ─── Characters ──────────────────────────────────────────────────────
const upsertCharacterStmt = db.prepare(`
  INSERT INTO characters
    (character_id, name, access_token, refresh_token, token_expiry, linked_at)
  VALUES (@character_id, @name, @access_token, @refresh_token, @token_expiry, @linked_at)
  ON CONFLICT(character_id) DO UPDATE SET
    name=excluded.name,
    access_token=excluded.access_token,
    refresh_token=excluded.refresh_token,
    token_expiry=excluded.token_expiry
`);

function upsertCharacter({ characterId, name, tokens }) {
  upsertCharacterStmt.run({
    character_id: characterId,
    name,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    token_expiry: Date.now() + tokens.expires_in * 1000,
    linked_at: Date.now(),
  });
}

const updateTokensStmt = db.prepare(`
  UPDATE characters
  SET access_token=@access_token, refresh_token=@refresh_token, token_expiry=@token_expiry
  WHERE character_id=@character_id
`);

function updateTokens(characterId, tokens) {
  updateTokensStmt.run({
    character_id: characterId,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    token_expiry: Date.now() + tokens.expires_in * 1000,
  });
}

const saveSkillsStmt = db.prepare(`
  UPDATE characters
  SET skills_json=@skills_json, total_sp=@total_sp, skills_updated=@skills_updated
  WHERE character_id=@character_id
`);

function saveSkills(characterId, skills, totalSp) {
  saveSkillsStmt.run({
    character_id: characterId,
    skills_json: JSON.stringify(skills),
    total_sp: totalSp,
    skills_updated: Date.now(),
  });
}

const getCharacterStmt = db.prepare('SELECT * FROM characters WHERE character_id=?');
const getCharacter = (id) => getCharacterStmt.get(id);

const allCharactersStmt = db.prepare(
  'SELECT * FROM characters ORDER BY name COLLATE NOCASE'
);
const allCharacters = () => allCharactersStmt.all();

const deleteCharacterStmt = db.prepare('DELETE FROM characters WHERE character_id=?');
const deleteCharacter = (id) => deleteCharacterStmt.run(id);

// ─── Fits ────────────────────────────────────────────────────────────
const insertFitStmt = db.prepare(`
  INSERT INTO fits (name, ship, eft, requirements_json, created_by, created_at)
  VALUES (@name, @ship, @eft, @requirements_json, @created_by, @created_at)
`);

function insertFit({ name, ship, eft, requirements, createdBy }) {
  const info = insertFitStmt.run({
    name,
    ship,
    eft,
    requirements_json: JSON.stringify(requirements),
    created_by: createdBy ?? null,
    created_at: Date.now(),
  });
  return info.lastInsertRowid;
}

const allFitsStmt = db.prepare('SELECT * FROM fits ORDER BY ship, name COLLATE NOCASE');
const allFits = () => allFitsStmt.all();

const getFitStmt = db.prepare('SELECT * FROM fits WHERE id=?');
const getFit = (id) => getFitStmt.get(id);

const deleteFitStmt = db.prepare('DELETE FROM fits WHERE id=?');
const deleteFit = (id) => deleteFitStmt.run(id);

// ─── Type cache ──────────────────────────────────────────────────────
const putTypeStmt = db.prepare(`
  INSERT INTO types_cache (type_id, name, requirements_json, fetched_at)
  VALUES (@type_id, @name, @requirements_json, @fetched_at)
  ON CONFLICT(type_id) DO UPDATE SET
    name=excluded.name,
    requirements_json=excluded.requirements_json,
    fetched_at=excluded.fetched_at
`);

function putType(typeId, name, requirements) {
  putTypeStmt.run({
    type_id: typeId,
    name,
    requirements_json: JSON.stringify(requirements),
    fetched_at: Date.now(),
  });
}

const getTypeStmt = db.prepare('SELECT * FROM types_cache WHERE type_id=?');
const getType = (id) => getTypeStmt.get(id);

module.exports = {
  upsertCharacter,
  updateTokens,
  saveSkills,
  getCharacter,
  allCharacters,
  deleteCharacter,
  insertFit,
  allFits,
  getFit,
  deleteFit,
  putType,
  getType,
};
