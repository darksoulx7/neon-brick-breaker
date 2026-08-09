const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// --- Game State and Elements ---
const STATE = { START: 'start', PLAYING: 'playing', PAUSED: 'paused', GAMEOVER: 'gameover', WIN: 'win' };
let gameState = STATE.START;
let score;
let lives;
let particles = [];
let powerups = [];
let brickInfo;
let bricks;
let balls;
let paddle;
let slowExpireAt = 0;
let wideExpireAt = 0;
let highScore = Number(localStorage.getItem('neonBrickBreakerHighScore')) || 0;
let audioCtx = null;

const neonColors = ['#ff00ff', '#00ffff', '#ffff00', '#00ff00', '#ff0000'];
const POWERUP_TYPES = [
    { type: 'wide', color: '#00ff00', label: 'W' },
    { type: 'slow', color: '#ffff00', label: 'S' },
    { type: 'multi', color: '#ff00ff', label: 'M' },
    { type: 'life', color: '#ff3333', label: '+' }
];
const POWERUP_CHANCE = 0.18;
const POWERUP_SIZE = 18;
const POWERUP_FALL_SPEED = 2.2;
const WIDE_DURATION = 8000;
const SLOW_DURATION = 8000;

// --- Audio ---
function getAudioCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
}

function playTone(freq, duration = 0.1, type = 'square', vol = 0.15) {
    try {
        const ctxA = getAudioCtx();
        const osc = ctxA.createOscillator();
        const gain = ctxA.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.value = vol;
        gain.gain.exponentialRampToValueAtTime(0.001, ctxA.currentTime + duration);
        osc.connect(gain);
        gain.connect(ctxA.destination);
        osc.start();
        osc.stop(ctxA.currentTime + duration);
    } catch (e) {
        // Web Audio unavailable in this environment; fail silently.
    }
}

function playArpeggio(freqs, duration = 0.1, gap = 100, type = 'square', vol = 0.15) {
    freqs.forEach((f, i) => setTimeout(() => playTone(f, duration, type, vol), i * gap));
}

// --- Game Initialization and Reset ---
function createBall() {
    const speed = canvas.width / 150;
    return {
        radius: 10,
        baseSpeed: speed,
        x: canvas.width / 2,
        y: paddle.y - 10 - 5,
        dx: speed,
        dy: -speed
    };
}

function resetGame() {
    score = 0;
    lives = 3;
    particles = [];
    powerups = [];
    slowExpireAt = 0;
    wideExpireAt = 0;

    // Paddle properties
    paddle = {
        baseWidth: canvas.width / 6,
        height: 12,
        speed: 12,
        dx: 0
    };
    paddle.width = paddle.baseWidth;
    paddle.x = (canvas.width / 2) - (paddle.width / 2);
    paddle.y = canvas.height - 25;

    // Ball(s)
    balls = [createBall()];

    // Brick properties
    brickInfo = {
        rows: 5,
        cols: 9,
        padding: 5,
        offsetY: canvas.height / 12,
        offsetX: 0,
        width: 0,
        height: 0
    };
    const totalPaddingWidth = brickInfo.padding * (brickInfo.cols - 1);
    const totalBrickWidth = canvas.width - totalPaddingWidth;
    brickInfo.width = totalBrickWidth / brickInfo.cols;
    brickInfo.height = canvas.height / 25;

    // Create bricks
    bricks = [];
    for (let c = 0; c < brickInfo.cols; c++) {
        bricks[c] = [];
        for (let r = 0; r < brickInfo.rows; r++) {
            const x = c * (brickInfo.width + brickInfo.padding) + brickInfo.offsetX;
            const y = r * (brickInfo.height + brickInfo.padding) + brickInfo.offsetY;
            const color = neonColors[Math.floor(Math.random() * neonColors.length)];
            const maxHits = Math.random() < 0.25 ? 2 : 1;
            bricks[c][r] = { x, y, visible: true, color, hits: maxHits, maxHits };
        }
    }
}

function startGame() {
    resetGame();
    gameState = STATE.PLAYING;
    getAudioCtx();
}

function togglePause() {
    if (gameState === STATE.PLAYING) gameState = STATE.PAUSED;
    else if (gameState === STATE.PAUSED) gameState = STATE.PLAYING;
}

function handlePrimaryAction() {
    if (gameState === STATE.START || gameState === STATE.GAMEOVER || gameState === STATE.WIN) {
        startGame();
    } else {
        togglePause();
    }
}

// --- Canvas and Responsiveness ---
function resizeCanvas() {
    canvas.width = Math.min(window.innerWidth * 0.9, 1000);
    canvas.height = canvas.width * (9 / 16);
    resetGame();
    gameState = STATE.START;
}
window.addEventListener('resize', resizeCanvas);


// --- Particle System ---
function createParticles(x, y, color) {
    for (let i = 0; i < 15; i++) {
        particles.push({
            x, y,
            radius: Math.random() * 3 + 1,
            color: color,
            velocityX: (Math.random() - 0.5) * 6,
            velocityY: (Math.random() - 0.5) * 6,
            alpha: 1
        });
    }
}

function drawParticles() {
    particles.forEach(p => {
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.restore();
    });
}

function updateParticles() {
    particles.forEach((p, index) => {
        p.x += p.velocityX;
        p.y += p.velocityY;
        p.alpha -= 0.02;
        if (p.alpha <= 0) particles.splice(index, 1);
    });
}

// --- Power-ups ---
function maybeSpawnPowerup(brick) {
    if (Math.random() < POWERUP_CHANCE) {
        const def = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
        powerups.push({
            x: brick.x + brickInfo.width / 2,
            y: brick.y + brickInfo.height / 2,
            ...def
        });
    }
}

function applyPowerup(type) {
    playArpeggio([660, 880], 0.08, 80, 'square', 0.15);
    switch (type) {
        case 'wide':
            wideExpireAt = Date.now() + WIDE_DURATION;
            break;
        case 'slow':
            slowExpireAt = Date.now() + SLOW_DURATION;
            break;
        case 'multi': {
            const source = balls[0];
            if (source) {
                balls.push({ ...source, dx: -source.dx });
                balls.push({ ...source, dx: source.baseSpeed * 0.7, dy: -source.baseSpeed * 0.7 });
            }
            break;
        }
        case 'life':
            lives++;
            break;
    }
}

function updatePowerups() {
    for (let i = powerups.length - 1; i >= 0; i--) {
        const p = powerups[i];
        p.y += POWERUP_FALL_SPEED;

        const caught = p.y + POWERUP_SIZE / 2 > paddle.y && p.y - POWERUP_SIZE / 2 < paddle.y + paddle.height &&
            p.x > paddle.x && p.x < paddle.x + paddle.width;

        if (caught) {
            applyPowerup(p.type);
            powerups.splice(i, 1);
        } else if (p.y - POWERUP_SIZE / 2 > canvas.height) {
            powerups.splice(i, 1);
        }
    }
}

// --- Game Logic ---
function increaseScore() {
    score++;
    if (score > highScore) {
        highScore = score;
        localStorage.setItem('neonBrickBreakerHighScore', String(highScore));
    }
    if (score === brickInfo.rows * brickInfo.cols) {
        gameState = STATE.WIN;
        playArpeggio([440, 554, 659, 880], 0.15, 120, 'square', 0.18);
    }
}

function loseLife() {
    lives--;
    if (lives <= 0) {
        gameState = STATE.GAMEOVER;
        playTone(180, 0.5, 'sawtooth', 0.2);
        setTimeout(() => playTone(120, 0.6, 'sawtooth', 0.2), 200);
    } else {
        playTone(200, 0.3, 'sawtooth', 0.15);
        balls.push(createBall());
    }
}

function moveBalls() {
    for (let i = balls.length - 1; i >= 0; i--) {
        const ball = balls[i];
        const speed = ball.baseSpeed * (Date.now() < slowExpireAt ? 0.55 : 1);
        ball.dx = Math.sign(ball.dx || 1) * speed;
        ball.dy = Math.sign(ball.dy || -1) * speed;

        ball.x += ball.dx;
        ball.y += ball.dy;

        // Wall collision
        if (ball.x + ball.radius > canvas.width || ball.x - ball.radius < 0) {
            ball.dx *= -1;
            playTone(150, 0.05, 'square', 0.08);
        }
        if (ball.y - ball.radius < 0) {
            ball.dy *= -1;
            playTone(150, 0.05, 'square', 0.08);
        }

        // Fell below paddle
        if (ball.y + ball.radius > canvas.height) {
            balls.splice(i, 1);
            continue;
        }

        // Paddle collision
        if (ball.dy > 0 && ball.y + ball.radius > paddle.y && ball.y - ball.radius < paddle.y + paddle.height &&
            ball.x > paddle.x && ball.x < paddle.x + paddle.width) {
            ball.dy = -Math.abs(ball.dy);
            playTone(220, 0.07, 'square', 0.12);
        }

        // Brick collision
        bricks.forEach(col => col.forEach(brick => {
            if (brick.visible && ball.x > brick.x && ball.x < brick.x + brickInfo.width && ball.y > brick.y && ball.y < brick.y + brickInfo.height) {
                ball.dy *= -1;
                brick.hits--;
                if (brick.hits <= 0) {
                    brick.visible = false;
                    increaseScore();
                    createParticles(ball.x, ball.y, brick.color);
                    playTone(440 + Math.random() * 200, 0.08, 'square', 0.15);
                    maybeSpawnPowerup(brick);
                } else {
                    playTone(330, 0.05, 'triangle', 0.12);
                }
            }
        }));
    }

    if (balls.length === 0) loseLife();
}

function movePaddle() {
    paddle.width = paddle.baseWidth * (Date.now() < wideExpireAt ? 1.6 : 1);
    paddle.x += paddle.dx;
    if (paddle.x < 0) paddle.x = 0;
    if (paddle.x + paddle.width > canvas.width) paddle.x = canvas.width - paddle.width;
}

function movePaddleToClientX(clientX) {
    const rect = canvas.getBoundingClientRect();
    const scale = canvas.width / rect.width;
    paddle.x = (clientX - rect.left) * scale - paddle.width / 2;
}


// --- Drawing Functions ---
function drawPaddle() {
    ctx.beginPath();
    ctx.rect(paddle.x, paddle.y, paddle.width, paddle.height);
    ctx.fillStyle = '#0ff';
    ctx.shadowBlur = 15;
    ctx.shadowColor = '#0ff';
    ctx.fill();
    ctx.closePath();
}

function drawBalls() {
    balls.forEach(ball => {
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#ff00ff';
        ctx.shadowBlur = 20;
        ctx.shadowColor = '#ff00ff';
        ctx.fill();
        ctx.closePath();
    });
}

function drawBricks() {
    bricks.forEach(col => col.forEach(brick => {
        if (brick.visible) {
            ctx.save();
            ctx.globalAlpha = brick.hits < brick.maxHits ? 0.5 : 1;
            ctx.beginPath();
            ctx.rect(brick.x, brick.y, brickInfo.width, brickInfo.height);
            ctx.fillStyle = brick.color;
            ctx.shadowBlur = 10;
            ctx.shadowColor = brick.color;
            ctx.fill();
            ctx.closePath();
            ctx.restore();
        }
    }));
}

function drawPowerups() {
    powerups.forEach(p => {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = p.color;
        ctx.shadowBlur = 12;
        ctx.shadowColor = p.color;
        ctx.fillRect(-POWERUP_SIZE / 2, -POWERUP_SIZE / 2, POWERUP_SIZE, POWERUP_SIZE);
        ctx.restore();

        ctx.save();
        ctx.fillStyle = '#000';
        ctx.font = `bold ${POWERUP_SIZE * 0.7}px Orbitron`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.label, p.x, p.y + 1);
        ctx.restore();
    });
}

function drawUI() {
    const fontSize = canvas.width / 40;
    ctx.font = `${fontSize}px Orbitron`;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.fillText(`Score: ${score}`, fontSize, fontSize * 1.5);
    ctx.fillText(`Lives: ${lives}`, fontSize, fontSize * 3);

    ctx.textAlign = 'right';
    ctx.fillText(`Best: ${highScore}`, canvas.width - fontSize, fontSize * 1.5);

    const badges = [];
    if (Date.now() < wideExpireAt) badges.push('WIDE');
    if (Date.now() < slowExpireAt) badges.push('SLOW');
    if (badges.length) {
        ctx.fillStyle = '#0ff';
        ctx.fillText(badges.join(' + '), canvas.width - fontSize, fontSize * 3);
    }
    ctx.textAlign = 'left';
}

function drawOverlay(title, lines) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0ff';
    ctx.shadowBlur = 20;
    ctx.shadowColor = '#0ff';
    ctx.font = `bold ${canvas.width / 18}px Orbitron`;
    ctx.fillText(title, canvas.width / 2, canvas.height / 2 - 30);

    ctx.shadowBlur = 8;
    ctx.fillStyle = '#fff';
    ctx.font = `${canvas.width / 45}px Orbitron`;
    lines.forEach((line, i) => {
        ctx.fillText(line, canvas.width / 2, canvas.height / 2 + 15 + i * (canvas.width / 32));
    });
    ctx.restore();
}

// --- Main Loop ---
function draw() {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    drawPaddle();
    drawBalls();
    drawBricks();
    drawPowerups();
    drawUI();
    drawParticles();

    if (gameState === STATE.START) {
        drawOverlay('NEON BRICK BREAKER', [
            'Move: Arrow Keys / Mouse / Touch',
            'Pause: Space',
            `Best Score: ${highScore}`,
            'Click / Tap / Space to Start'
        ]);
    } else if (gameState === STATE.PAUSED) {
        drawOverlay('PAUSED', ['Click / Tap / Space to Resume']);
    } else if (gameState === STATE.GAMEOVER) {
        drawOverlay('GAME OVER', [`Score: ${score}`, `Best: ${highScore}`, 'Click / Tap / Space to Restart']);
    } else if (gameState === STATE.WIN) {
        drawOverlay('YOU WIN!', [`Score: ${score}`, `Best: ${highScore}`, 'Click / Tap / Space to Play Again']);
    }
}

function update() {
    if (gameState === STATE.PLAYING) {
        movePaddle();
        moveBalls();
        updatePowerups();
    }
    updateParticles();
    draw();
    requestAnimationFrame(update);
}


// --- Event Handlers ---
document.addEventListener('keydown', e => {
    if (['ArrowRight', 'Right', 'ArrowLeft', 'Left', ' ', 'Spacebar', 'Enter'].includes(e.key)) {
        e.preventDefault();
    }

    if (gameState === STATE.PLAYING) {
        if (e.key === 'Right' || e.key === 'ArrowRight') paddle.dx = paddle.speed;
        else if (e.key === 'Left' || e.key === 'ArrowLeft') paddle.dx = -paddle.speed;
    }

    if (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter') handlePrimaryAction();
    else if (e.key === 'p' || e.key === 'P') togglePause();
});

document.addEventListener('keyup', e => {
    if (['Right', 'ArrowRight', 'Left', 'ArrowLeft'].includes(e.key)) paddle.dx = 0;
});

canvas.addEventListener('click', handlePrimaryAction);

canvas.addEventListener('mousemove', e => {
    if (gameState !== STATE.PLAYING) return;
    movePaddleToClientX(e.clientX);
});

canvas.addEventListener('touchstart', e => {
    e.preventDefault();
    if (gameState === STATE.PLAYING) {
        movePaddleToClientX(e.touches[0].clientX);
    } else {
        handlePrimaryAction();
    }
}, { passive: false });

canvas.addEventListener('touchmove', e => {
    if (gameState !== STATE.PLAYING) return;
    e.preventDefault();
    movePaddleToClientX(e.touches[0].clientX);
}, { passive: false });


// --- Test Hooks ---
// Read-only state + deterministic actions for the Playwright test suite (tests/).
// Inert during normal play: nothing here runs unless a test calls it.
window.__game = {
    getState: () => gameState,
    getScore: () => score,
    getLives: () => lives,
    getHighScore: () => highScore,
    getBallCount: () => balls.length,
    getBricksRemaining: () => bricks.flat().filter(b => b.visible).length,
    getTotalBricks: () => brickInfo.rows * brickInfo.cols,
    getPaddle: () => ({ x: paddle.x, width: paddle.width, baseWidth: paddle.baseWidth }),
    getPowerupCount: () => powerups.length,
    isWideActive: () => Date.now() < wideExpireAt,
    isSlowActive: () => Date.now() < slowExpireAt,

    start: () => startGame(),
    pause: () => { if (gameState === STATE.PLAYING) togglePause(); },
    resume: () => { if (gameState === STATE.PAUSED) togglePause(); },

    winInstantly: () => {
        bricks.forEach(col => col.forEach(brick => { brick.visible = false; brick.hits = 0; }));
        score = brickInfo.rows * brickInfo.cols;
        if (score > highScore) {
            highScore = score;
            localStorage.setItem('neonBrickBreakerHighScore', String(highScore));
        }
        gameState = STATE.WIN;
    },
    breakAllButOneBrick: () => {
        const total = brickInfo.rows * brickInfo.cols;
        let broken = 0;
        bricks.forEach(col => col.forEach(brick => {
            if (broken < total - 1) { brick.visible = false; brick.hits = 0; broken++; }
        }));
        score = broken;
    },
    loseAllBalls: () => { balls = []; },
    setLives: n => { lives = n; },

    spawnPowerupAtPaddle: type => {
        const def = POWERUP_TYPES.find(t => t.type === type) || POWERUP_TYPES[0];
        powerups.push({ x: paddle.x + paddle.width / 2, y: paddle.y, ...def });
    }
};

// --- Start Game ---
resizeCanvas();
update();
