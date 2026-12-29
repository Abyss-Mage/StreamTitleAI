// backend/utils/games.js
// Looks up verified facts about a game or modpack: Steam, then Modrinth, then CurseForge (needs a key).
const axios = require('axios');

const TIMEOUT = 5000;
const simplify = (name) => String(name || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Search engines always return something, so only accept a result whose name really matches.
function sameGame(found, wanted) {
  const a = simplify(found);
  const b = simplify(wanted);
  return a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a));
}

async function fromSteam(name) {
  const search = await axios.get('https://store.steampowered.com/api/storesearch/', {
    params: { term: name, l: 'en', cc: 'us' }, timeout: TIMEOUT,
  });
  const item = search.data.items?.find((i) => sameGame(i.name, name));
  if (!item) return null;
  const details = await axios.get('https://store.steampowered.com/api/appdetails', { params: { appids: item.id }, timeout: TIMEOUT });
  const game = details.data?.[item.id]?.data;
  return game && {
    source: 'Steam',
    name: game.name,
    description: game.short_description,
    genres: (game.genres || []).map((g) => g.description),
    developers: game.developers || [],
  };
}

async function fromModrinth(name) {
  const search = await axios.get('https://api.modrinth.com/v2/search', {
    params: { query: name, limit: 1, facets: '[["project_type:modpack"]]' }, timeout: TIMEOUT,
  });
  const pack = search.data.hits?.[0];
  return sameGame(pack?.title, name) ? {
    source: 'Modrinth', name: pack.title, description: pack.description, categories: pack.categories, versions: pack.versions,
  } : null;
}

async function fromCurseForge(name) {
  if (!process.env.CURSEFORGE_API_KEY) return null;
  const search = await axios.get('https://api.curseforge.com/v1/mods/search', {
    params: { gameId: 432, classId: 4471, searchFilter: name, pageSize: 1 }, // Minecraft modpacks
    headers: { 'x-api-key': process.env.CURSEFORGE_API_KEY }, timeout: TIMEOUT,
  });
  const mod = search.data.data?.[0];
  return sameGame(mod?.name, name) ? {
    source: 'CurseForge', name: mod.name, description: mod.summary, categories: (mod.categories || []).map((c) => c.name),
  } : null;
}

async function findGameFacts(name) {
  for (const lookup of [fromSteam, fromModrinth, fromCurseForge]) {
    try {
      const facts = await lookup(name);
      if (facts) return facts;
    } catch (error) {
      console.error(`[StreamTitle.AI] ${lookup.name} failed:`, error.message);
    }
  }
  // Console exclusives, new and small games are in none of the three, so carry on with the name alone.
  return { source: 'Direct Input', name };
}

module.exports = { findGameFacts };
