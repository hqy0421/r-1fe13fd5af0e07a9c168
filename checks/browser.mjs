import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createPracticeServer } from '../server.mjs';

async function until(predicate, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await predicate()) return;
    await delay(70);
  }
  throw new Error('Timed out: ' + description);
}

async function connect(child) {
  let info = '';
  let failure;
  child.stderr.on('data', chunk => { info += chunk; });
  child.once('error', error => { failure = error; });
  await until(() => {
    if (failure) throw failure;
    return info.includes('DevTools listening on ws://127.0.0.1:');
  }, 'local browser started');
  const port = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(info)[1];
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const socket = new WebSocket(tabs.find(item => item.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const result = JSON.parse(event.data);
    if (pending.has(result.id)) pending.get(result.id)(result);
  });
  async function send(method, params = {}) {
    const id = ++sequence;
    let timer;
    const reply = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Browser request timed out: ' + method)), 8_000);
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    }).finally(() => {
      clearTimeout(timer);
      pending.delete(id);
    });
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  }
  return {
    close: () => socket.close(), send,
    async evaluate(action) {
      const outcome = await send('Runtime.evaluate', {
        expression: '(' + action.toString() + ')()', returnByValue: true, awaitPromise: true,
      });
      if (outcome.exceptionDetails) throw new Error(outcome.exceptionDetails.exception?.description ?? outcome.exceptionDetails.text);
      return outcome.result.value;
    },
  };
}

const directory = await mkdtemp(join(tmpdir(), 'pitchloom-browser-'));
const server = createPracticeServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = spawn(process.env.CHROMIUM_BIN ?? 'chromium', [
  '--headless', '--disable-gpu', '--autoplay-policy=no-user-gesture-required',
  '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
  '--window-size=930,1024', '--user-data-dir=' + join(directory, 'profile'), 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const finished = new Promise(resolve => browser.once('close', resolve));
let page;
try {
  page = await connect(browser);
  const evaluate = page.evaluate;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 392, height: 840, deviceScaleFactor: 2, mobile: true });
  await page.send('Page.navigate', { url: origin });
  await until(() => evaluate(() => document.querySelector('#beat-cards button')), 'native practice entry');
  await evaluate(() => {
    window.studio = document.querySelector('#studio');
    window.room = key => document.querySelector('[data-room="' + key + '"]').click();
    window.press = text => [...studio.querySelectorAll('button')].find(btn => btn.textContent === text).click();
    window.setValue = (caption, value) => {
      const field = [...studio.querySelectorAll('label')].find(label => label.firstChild.nodeValue === caption);
      const control = field.querySelector('input,select,textarea');
      control.value = value;
      control.dispatchEvent(new Event('input', { bubbles: true }));
      control.dispatchEvent(new Event('change', { bubbles: true }));
    };
    room('ear');
    setValue('每组题数', 4);
    press('开始一组');
  });
  for (let rep = 0; rep < 4; rep++) {
    await evaluate(() => {
      press('试听这一题');
      setValue('听到的音程', 2);
    });
    await until(() => evaluate(() => !studio.querySelector('[data-submit-answer]')?.disabled), 'Web Audio clock began');
    await evaluate(() => press('确认所选'));
  }
  await evaluate(() => press('保存本组记录'));
  assert.match(await evaluate(() => studio.textContent), /本组练耳已保存/u);
  await evaluate(() => {
    studio.close();
    room('melody');
    setValue('音符，拍与拍之间留空格', 'C4 D4 - A4');
    press('生成旋律卡');
    press('试听整条旋律');
  });
  await until(() => evaluate(() => studio.querySelector('output').value.startsWith('播放')), 'audible melody started');
  assert.match(await evaluate(() => studio.textContent), /440\.00 Hz/u);
  await evaluate(() => {
    studio.close();
    room('listening');
  });
  await until(() => evaluate(() => studio.textContent.includes('有效电平 dBFS')), 'recorded signal actual level');
  assert.equal(await evaluate(() => studio.querySelectorAll('canvas').length), 2);
  await evaluate(() => {
    studio.close();
    room('pulse');
    setValue('第 2 拍', 0);
    press('播放节拍');
  });
  await until(() => evaluate(() => studio.querySelector('[data-pulse="1"][data-accent="0"]')), 'rendered silent slot in beat grid');
  await evaluate(() => {
    studio.close();
    room('scale');
    setValue('音阶', 'chromatic');
    press('生成音阶');
  });
  assert.equal(await evaluate(() => studio.querySelectorAll('.studio-scale-track button').length), 25);
  await evaluate(() => {
    studio.close();
    room('plan');
    setValue('计划名称', '周五上行练习');
    press('新建计划');
    setValue('事项', '辨认二度');
    setValue('计划分钟', 7);
    press('添加到这次计划');
    const select = studio.querySelector('[aria-label="辨认二度 练习状态"]');
    select.value = '练过';
    press('登记');
  });
  assert.match(await evaluate(() => studio.textContent), /已练分钟7/u);
  await evaluate(() => {
    studio.close();
    room('focus');
    setValue('每轮分钟', 1);
    press('开始计时');
  });
  await until(() => evaluate(() => studio.querySelector('progress').value > 0), 'focus timer advances');
  await page.send('Page.reload');
  await until(() => evaluate(() => document.querySelector('#beat-cards button')), 'loaded again');
  await evaluate(() => document.querySelector('[data-room=plan]').click());
  await until(() => evaluate(() => document.querySelector('#studio').textContent.includes('周五上行练习')), 'persisted plan reopened');
  console.log('PASS: 392px practice UI, audible ear exercise and melody, level and spectrum, silent pulse, scale card, planned exercises persist and focus timer advances');
} finally {
  page?.close();
  browser.kill();
  await finished;
  await new Promise(resolve => server.close(resolve));
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
