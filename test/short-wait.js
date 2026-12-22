// Loaded into the server by a test: a closed note is removed from memory after 0.3 instead of 30 seconds
'use strict';
const wait = global.setTimeout;
global.setTimeout = (fn, ms, ...args) => wait(fn, ms === 30000 ? 300 : ms, ...args);
