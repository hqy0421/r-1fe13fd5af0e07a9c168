import { noteLabel } from "./phrases.mjs";

export const intervalLabels = {
  0: "同音", 1: "小二度", 2: "大二度", 3: "小三度", 4: "大三度", 5: "纯四度",
  6: "三全音", 7: "纯五度", 8: "小六度", 9: "大六度", 10: "小七度", 11: "大七度", 12: "八度",
};

export const earSets = {
  start: { name: "入门五组", values: [0, 2, 4, 7, 12] },
  thirds: { name: "二度到四度", values: [1, 2, 3, 4, 5] },
  wide: { name: "四度到八度", values: [5, 6, 7, 8, 9, 10, 11, 12] },
  all: { name: "完整十二音", values: Object.keys(intervalLabels).map(Number) },
};

export const courseDirections = { up: "上行", down: "下行", both: "上行和下行混合", chord: "同时鸣响" };

function between(low, high, random) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error("需要 0 到 1 之间的随机值。");
  return low + Math.floor((high - low + 1) * value);
}

function mix(items, random) {
  const shuffled = items.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const index = between(0, i, random);
    [shuffled[index], shuffled[i]] = [shuffled[i], shuffled[index]];
  }
  return shuffled;
}

function courseOptions(input) {
  if (!input || !Object.hasOwn(earSets, input.set) || !Object.hasOwn(courseDirections, input.direction) ||
    !Number.isInteger(input.total) || input.total < 4 || input.total > 20) {
    throw new Error("请选择支持的方向、音程组及 4 至 20 题。");
  }
  if (!Number.isFinite(input.reference) || input.reference < 390 || input.reference > 490) {
    throw new Error("基准 A4 需在 390 至 490 Hz 内。");
  }
  return { set: input.set, direction: input.direction, total: input.total, reference: input.reference };
}

export function newCourse(input, random = Math.random) {
  const options = courseOptions(input);
  const ids = earSets[options.set].values;
  const queue = [];
  while (queue.length < options.total) {
    const pass = mix(ids, random);
    if (pass[0] === queue.at(-1)) [pass[0], pass[1]] = [pass[1], pass[0]];
    queue.push(...pass);
  }
  const items = queue.slice(0, options.total).map((interval, index) => {
    const motion = options.direction === "both" ? between(0, 1, random) ? "up" : "down" : options.direction;
    const from = motion === "down" ? between(60, 76, random) : between(52, 68, random);
    const to = from + (motion === "down" ? -interval : interval);
    return { id: index + 1, from, to, interval, motion };
  });
  return { ...options, items };
}

export function recordAnswer(course, answers, choice) {
  if (!earSets[course.set].values.includes(choice) || answers.length >= course.items.length) {
    throw new Error("这组目前没有可提交的作答。");
  }
  const position = answers.length;
  const item = course.items[position];
  return [...answers, { id: item.id, choice, correct: item.interval, matched: choice === item.interval }];
}

export function summarizeCourse(course, answers) {
  if (!Array.isArray(answers) || answers.length !== course.total) throw new Error("需要完成整组练耳。");
  const choices = earSets[course.set].values;
  const counts = new Map(choices.map(interval => [interval, { interval, asked: 0, correct: 0, wrong: {} }]));
  const rows = answers.map((answer, index) => {
    const item = course.items[index];
    const key = answer.choice;
    if (!choices.includes(key) || item.id !== answer.id || answer.correct !== item.interval ||
      answer.matched !== (key === item.interval)) throw new Error("练耳结果与出题记录不匹配。");
    const group = counts.get(item.interval);
    group.asked++;
    if (answer.matched) group.correct++;
    else group.wrong[key] = (group.wrong[key] ?? 0) + 1;
    return { ...answer, from: item.from, to: item.to, motion: item.motion, played: noteLabel(item.from) + " – " + noteLabel(item.to) };
  });
  return { rows, distribution: [...counts.values()], right: rows.filter(row => row.matched).length };
}
