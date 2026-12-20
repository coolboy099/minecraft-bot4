const express = require('express');
const mineflayer = require('mineflayer');
const { pathfinder, Movements } = require('mineflayer-pathfinder');
const minecraftData = require('minecraft-data');

// =====================================================
// BETA 4.2 - RENDER HEALTH SERVER
// =====================================================

const app = express();
const PORT = process.env.PORT || 10000;

let bot = null;
let currentBot = 0;
let connected = false;
let lastError = null;
let reconnectAttempt = 0;
let intentionalDisconnect = false;

app.get('/', (req, res) => {
  res.send('Beta 4.2 Minecraft bot is running.');
});

app.get('/health', (req, res) => {
  res.status(200).json({
    project: 'Beta 4.2',
    status: connected ? 'connected' : 'running',
    bot: bot && bot.entity ? 'connected' : 'disconnected',
    currentBot: BOT_NAMES[currentBot],
    server: SERVER.host + ':' + SERVER.port,
    minecraftVersion: bot ? bot.version : null,
    lastError,
    uptime: Math.floor(process.uptime())
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('Beta 4.2 web server listening on port ' + PORT);
});

// =====================================================
// MINECRAFT SERVER
// =====================================================

const SERVER = {
  host: 'dtdc.aternos.me',
  port: 50009
};

// =====================================================
// UNIQUE BOT NAMES
// Kept separate from Beta 4 to avoid username collisions.
// =====================================================

const BOT_NAMES = [
  'beta42',
  'beta42g2',
  'beta42g3',
  'beta42g4',
  'beta42g5'
];

// =====================================================
// TIMINGS - same features as Beta 4
// =====================================================

const RECONNECT_DELAY = 60 * 1000;
const MAX_RECONNECT_DELAY = 5 * 60 * 1000;
const BOT_ROTATION = 5 * 60 * 60 * 1000;
const CHAT_INTERVAL = 2 * 60 * 1000;
const BREAK_INTERVAL = 5 * 60 * 1000;
const SPAWN_STABILIZE_DELAY = 2500;

// =====================================================
// TIMERS / STATE
// =====================================================

let movementTimer = null;
let movementTimeout = null;
let chatTimer = null;
let breakTimer = null;
let rotationTimer = null;
let reconnectTimer = null;
let spawnStartupTimer = null;

// =====================================================
// CHAT MESSAGES - same behaviour as Beta 4
// =====================================================

const messages = [
  'Hello I am bot',
  'Made by divyansh daddy',
  'Arey u doing fun?',
  'I am just chilling here',
  'Minecraft life OP hai',
  'Kya scene hai bro?'
];

// =====================================================
// START BOT
// =====================================================

function startBot() {
  clearReconnect();
  intentionalDisconnect = false;
  connected = false;
  lastError = null;

  const username = BOT_NAMES[currentBot];

  console.log('');
  console.log('================================');
  console.log('Beta 4.2 starting: ' + username);
  console.log('Server: ' + SERVER.host + ':' + SERVER.port);
  console.log('================================');

  try {
    bot = mineflayer.createBot({
      host: SERVER.host,
      port: SERVER.port,
      username,
      // This is for offline-mode Java servers only, matching Beta 4.
      auth: 'offline',
      // Let Mineflayer detect the server version automatically.
      version: false
    });
  } catch (error) {
    lastError = error.message;
    console.log('Could not create bot connection: ' + error.message);
    scheduleReconnect();
    return;
  }

  bot.loadPlugin(pathfinder);

  bot.once('spawn', () => {
    connected = true;
    reconnectAttempt = 0;
    lastError = null;

    console.log(username + ' joined successfully!');
    console.log('Detected Minecraft version: ' + bot.version);

    try {
      const mcData = minecraftData(bot.version);
      const movements = new Movements(bot, mcData);
      bot.pathfinder.setMovements(movements);
      console.log('Pathfinder movement data ready.');
    } catch (error) {
      console.log('Pathfinder setup warning: ' + error.message);
    }

    // Give the player/entity and world a moment to stabilize before actions.
    spawnStartupTimer = setTimeout(() => {
      if (!bot || !bot.entity || !connected) return;

      startRandomMovement();
      startChat();
      startBlockBreaking();

      rotationTimer = setTimeout(() => {
        rotateBot();
      }, BOT_ROTATION);
    }, SPAWN_STABILIZE_DELAY);
  });

  bot.on('death', () => {
    console.log(username + ' died.');

    setTimeout(() => {
      if (!bot || !connected) return;

      try {
        bot.respawn();
        console.log(username + ' respawn requested.');
      } catch (error) {
        console.log('Respawn error: ' + error.message);
      }
    }, 1500);
  });

  bot.on('kicked', reason => {
    connected = false;
    lastError = 'Kicked: ' + safeReason(reason);
    console.log('BOT KICKED: ' + safeReason(reason));
    cleanup();
    scheduleReconnect();
  });

  bot.on('end', reason => {
    connected = false;
    console.log('Connection ended: ' + String(reason || 'unknown'));
    cleanup();

    if (!intentionalDisconnect) {
      scheduleReconnect();
    }
  });

  bot.on('error', error => {
    lastError = error.message;
    console.log('Minecraft error: ' + error.message);

    // Auto-version detection can fail while the Aternos server is offline.
    // Retry with backoff instead of repeatedly hammering the server.
    if (!connected && !intentionalDisconnect) {
      scheduleReconnect();
    }
  });
}

// =====================================================
// RANDOM MOVEMENT
// Same random-walk feature, with shorter and gentler inputs
// to reduce invalid_player_movement kicks on laggy servers.
// =====================================================

function startRandomMovement() {
  stopMovement();

  function randomMove() {
    if (!bot || !bot.entity || !connected) return;

    try {
      bot.clearControlStates();

      const directions = ['forward', 'back', 'left', 'right'];
      const direction = directions[random(0, directions.length - 1)];
      const duration = random(700, 1600);

      console.log('Moving ' + direction + ' for ' + duration + 'ms');
      bot.setControlState(direction, true);

      // Keep occasional jumps, only while grounded.
      if (Math.random() < 0.10 && bot.entity.onGround) {
        setTimeout(() => {
          if (!bot || !bot.entity || !connected || !bot.entity.onGround) return;
          bot.setControlState('jump', true);
          setTimeout(() => {
            if (bot && bot.entity && connected) {
              bot.setControlState('jump', false);
            }
          }, 150);
        }, random(250, 600));
      }

      // Keep occasional sneak behaviour, with a short duration.
      if (Math.random() < 0.15) {
        bot.setControlState('sneak', true);
        setTimeout(() => {
          if (bot && bot.entity && connected) {
            bot.setControlState('sneak', false);
          }
        }, random(500, 1000));
      }

      movementTimeout = setTimeout(() => {
        if (!bot || !bot.entity || !connected) return;

        bot.clearControlStates();
        movementTimer = setTimeout(randomMove, random(2000, 4000));
      }, duration);
    } catch (error) {
      console.log('Movement error: ' + error.message);
      movementTimer = setTimeout(randomMove, 3000);
    }
  }

  randomMove();
}

// =====================================================
// CHAT
// =====================================================

function startChat() {
  stopChat();
  let lastMessage = -1;

  chatTimer = setInterval(() => {
    if (!bot || !bot.entity || !connected) return;

    let index;
    do {
      index = random(0, messages.length - 1);
    } while (index === lastMessage && messages.length > 1);

    lastMessage = index;
    const message = messages[index];

    console.log('CHAT: ' + message);

    try {
      bot.chat(message);
    } catch (error) {
      console.log('Chat error: ' + error.message);
    }
  }, CHAT_INTERVAL);
}

// =====================================================
// BREAK BLOCK EVERY 5 MINUTES
// Retained from Beta 4. This changes blocks in the world.
// =====================================================

function startBlockBreaking() {
  stopBreaking();

  breakTimer = setInterval(async () => {
    if (!bot || !bot.entity || !connected) return;

    try {
      const block = bot.findBlock({
        matching: block => {
          if (!block) return false;
          return (
            block.name !== 'air' &&
            block.name !== 'bedrock' &&
            block.name !== 'water' &&
            block.name !== 'lava' &&
            block.diggable
          );
        },
        maxDistance: 4
      });

      if (!block) {
        console.log('No suitable block nearby.');
        return;
      }

      console.log('Breaking: ' + block.name);

      await bot.lookAt(block.position.offset(0.5, 0.5, 0.5));

      if (bot && bot.entity && connected && bot.canDigBlock(block)) {
        await bot.dig(block);
        console.log('Block broken!');
      }
    } catch (error) {
      console.log('Block break error: ' + error.message);
    }
  }, BREAK_INTERVAL);
}

// =====================================================
// 5-HOUR BOT ROTATION
// =====================================================

function rotateBot() {
  console.log('5 hours completed. Rotating bot.');
  intentionalDisconnect = true;
  cleanup();

  const oldBot = bot;
  bot = null;
  connected = false;

  if (oldBot) {
    try {
      oldBot.clearControlStates();
      oldBot.quit('Scheduled Beta 4.2 rotation');
    } catch (error) {
      console.log('Rotation disconnect warning: ' + error.message);
    }
  }

  currentBot = (currentBot + 1) % BOT_NAMES.length;
  console.log('Next bot: ' + BOT_NAMES[currentBot]);

  setTimeout(() => {
    intentionalDisconnect = false;
    startBot();
  }, RECONNECT_DELAY);
}

// =====================================================
// RECONNECT WITH BACKOFF
// Starts at 1 minute and increases up to 5 minutes if
// the Aternos server is offline or cannot be reached.
// =====================================================

function scheduleReconnect() {
  if (intentionalDisconnect || reconnectTimer) return;

  const delay = Math.min(
    RECONNECT_DELAY * Math.pow(2, reconnectAttempt),
    MAX_RECONNECT_DELAY
  );

  reconnectAttempt += 1;

  console.log('Reconnecting in ' + Math.round(delay / 1000) + ' seconds...');

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    startBot();
  }, delay);
}

// =====================================================
// CLEANUP
// =====================================================

function cleanup() {
  stopMovement();
  stopChat();
  stopBreaking();

  if (spawnStartupTimer) {
    clearTimeout(spawnStartupTimer);
    spawnStartupTimer = null;
  }

  if (rotationTimer) {
    clearTimeout(rotationTimer);
    rotationTimer = null;
  }
}

function stopMovement() {
  if (movementTimeout) {
    clearTimeout(movementTimeout);
    movementTimeout = null;
  }

  if (movementTimer) {
    clearTimeout(movementTimer);
    movementTimer = null;
  }

  if (bot) {
    try {
      bot.clearControlStates();
    } catch {}
  }
}

function stopChat() {
  if (chatTimer) {
    clearInterval(chatTimer);
    chatTimer = null;
  }
}

function stopBreaking() {
  if (breakTimer) {
    clearInterval(breakTimer);
    breakTimer = null;
  }
}

function clearReconnect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

// =====================================================
// HELPERS
// =====================================================

function random(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function safeReason(reason) {
  if (typeof reason === 'string') return reason;
  try {
    return JSON.stringify(reason);
  } catch {
    return String(reason);
  }
}

// =====================================================
// START
// =====================================================

startBot();
