// Development data for `npm run seed`. Small on purpose: enough to click through
// every feature and see non-empty statistics. Content is in Russian, like the UI.

import type { Role, TestSettings } from '@app/shared';

interface SeedUser {
  key: string;
  name: string;
  email: string;
  password: string;
  roles: readonly Role[];
}

/** Seed accounts. Development only: the seed script refuses to run in production. */
export const SEED_USERS = [
  { key: 'admin', name: 'Admin', email: 'admin@quizme.test', password: 'admin-pass-123', roles: ['admin'] },
  { key: 'student', name: 'Student', email: 'student@quizme.test', password: 'student-pass-123', roles: ['quiz_creator'] },
  {
    key: 'organizer',
    name: 'Organizer',
    email: 'organizer@quizme.test',
    password: 'organizer-pass-123',
    roles: ['quiz_creator', 'exam_organizer'],
  },
] as const satisfies readonly SeedUser[];
export type UserKey = (typeof SEED_USERS)[number]['key'];


export interface SeedTopic {
  key: string;
  parent?: string;
  title: string;
  description?: string;
  type: 'quiz' | 'vocabulary';
  sourceLang?: string;
  targetLang?: string;
  /** Set on a root: the author's private tree; children take their parent's owner. Not set: the public catalog. */
  owner?: UserKey;
  /** Hidden by the admin (moderation), with this reason. Private topics only. */
  hiddenReason?: string;
}

export const TOPICS: SeedTopic[] = [
  { key: 'prog', title: 'Программирование', type: 'quiz', description: 'Вопросы по языкам и инструментам' },
  { key: 'js', parent: 'prog', title: 'JavaScript', type: 'quiz' },
  { key: 'sql', parent: 'prog', title: 'SQL', type: 'quiz' },
  { key: 'en', title: 'Английский язык', type: 'vocabulary', sourceLang: 'en', targetLang: 'ru' },
  { key: 'food', parent: 'en', title: 'Еда', type: 'vocabulary', sourceLang: 'en', targetLang: 'ru' },
  { key: 'travel', parent: 'en', title: 'Путешествия', type: 'vocabulary', sourceLang: 'en', targetLang: 'ru' },
  // The student's private tree: shared with the organizer, one subtopic hidden by the admin.
  // The student sees all three (Черновик flagged hidden), the organizer two, the admin none.
  { key: 'my', owner: 'student', title: 'Мои заметки', type: 'quiz', description: 'Личные темы студента' },
  { key: 'algo', parent: 'my', title: 'Алгоритмы', type: 'quiz' },
  { key: 'draft', parent: 'my', title: 'Черновик', type: 'quiz', hiddenReason: 'Нарушает правила сайта' },
];

/** Private topics shared with other users (view only); access covers the subtree. */
export const TOPIC_SHARES: { topic: string; user: UserKey }[] = [{ topic: 'my', user: 'organizer' }];

export interface SeedQuestion {
  key: string;
  topic: string;
  text: string;
  /** Exactly 4; the first one is correct (the seed stores them shuffled). */
  options: [string, string, string, string];
  explanation: string;
  /** Default: published, manual. */
  draftFromLlm?: boolean;
}

export const QUESTIONS: SeedQuestion[] = [
  {
    key: 'js-typeof-null',
    topic: 'js',
    text: 'Что вернёт выражение typeof null?',
    options: ['"object"', '"null"', '"undefined"', '"number"'],
    explanation:
      'Это историческая ошибка первой реализации JavaScript. Исправить её нельзя: сломается обратная совместимость.',
  },
  {
    key: 'js-let-var',
    topic: 'js',
    text: 'Чем объявление let отличается от var?',
    options: [
      'У let блочная область видимости',
      'Переменную let нельзя переприсвоить',
      'var нельзя использовать внутри функции',
      'Ничем, это синонимы',
    ],
    explanation:
      'let видна только внутри блока { }, а var — во всей функции. Запрет переприсваивания — это свойство const, а не let.',
  },
  {
    key: 'js-map',
    topic: 'js',
    text: 'Что вернёт [1, 2, 3].map(x => x * 2)?',
    options: ['[2, 4, 6]', '[1, 2, 3]', '12', 'undefined'],
    explanation: 'map создаёт новый массив из результатов функции для каждого элемента. Исходный массив не меняется.',
  },
  {
    key: 'js-float',
    topic: 'js',
    text: 'Чему равно 0.1 + 0.2 === 0.3?',
    options: ['false', 'true', 'Будет TypeError', 'NaN'],
    explanation:
      'Числа хранятся в двоичном формате IEEE 754, где 0.1 и 0.2 представлены неточно: сумма равна 0.30000000000000004.',
  },
  {
    key: 'js-promise-all',
    topic: 'js',
    text: 'Какой метод ждёт все промисы и отклоняется при первой же ошибке?',
    options: ['Promise.all', 'Promise.allSettled', 'Promise.race', 'Promise.any'],
    explanation:
      'Promise.all отклоняется при первой ошибке. allSettled всегда дожидается всех, race берёт первый завершившийся, any — первый успешный.',
  },
  {
    key: 'sql-distinct',
    topic: 'sql',
    text: 'Как убрать повторяющиеся строки из результата запроса?',
    options: ['SELECT DISTINCT', 'SELECT UNIQUE ROWS', 'REMOVE DUPLICATES', 'FILTER DUPLICATES'],
    explanation: 'DISTINCT оставляет только уникальные строки результата. Остальные варианты не существуют в SQL.',
  },
  {
    key: 'sql-having',
    topic: 'sql',
    text: 'Чем HAVING отличается от WHERE?',
    options: [
      'HAVING фильтрует группы после GROUP BY',
      'HAVING работает быстрее WHERE',
      'WHERE можно использовать только с JOIN',
      'HAVING фильтрует строки до группировки',
    ],
    explanation:
      'WHERE отбрасывает строки до группировки, а HAVING — уже готовые группы, поэтому в нём можно использовать агрегаты вроде COUNT(*).',
  },
  {
    key: 'sql-left-join',
    topic: 'sql',
    text: 'Какой JOIN вернёт все строки левой таблицы, даже без пары в правой?',
    options: ['LEFT JOIN', 'INNER JOIN', 'RIGHT JOIN', 'CROSS JOIN'],
    explanation: 'LEFT JOIN сохраняет все строки левой таблицы. Если пары нет, столбцы правой таблицы будут NULL.',
  },
  {
    key: 'sql-count-null',
    topic: 'sql',
    text: 'Как COUNT(column) учитывает значения NULL?',
    options: ['Не считает их', 'Считает как 0', 'Выдаёт ошибку', 'Считает как 1'],
    explanation: 'COUNT(column) пропускает NULL. Чтобы посчитать все строки, используют COUNT(*).',
  },
  {
    key: 'sql-isolation',
    topic: 'sql',
    text: 'Какой уровень изоляции транзакций используется в PostgreSQL по умолчанию?',
    options: ['Read Committed', 'Serializable', 'Repeatable Read', 'Read Uncommitted'],
    explanation:
      'По умолчанию PostgreSQL использует Read Committed: каждый запрос видит данные, зафиксированные до его начала.',
    draftFromLlm: true,
  },
];

export interface SeedWord {
  topic: string;
  term: string;
  translation: string;
  transcription?: string;
  example?: string;
}

export const WORDS: SeedWord[] = [
  { topic: 'food', term: 'apple', translation: 'яблоко', transcription: '/ˈæp.əl/', example: 'An apple a day keeps the doctor away.' },
  { topic: 'food', term: 'bread', translation: 'хлеб', transcription: '/bred/', example: 'I buy fresh bread every morning.' },
  { topic: 'food', term: 'cheese', translation: 'сыр', transcription: '/tʃiːz/' },
  { topic: 'food', term: 'water', translation: 'вода', transcription: '/ˈwɔː.tər/', example: 'Can I have a glass of water?' },
  { topic: 'food', term: 'chicken', translation: 'курица', transcription: '/ˈtʃɪk.ɪn/' },
  { topic: 'food', term: 'carrot', translation: 'морковь', transcription: '/ˈkær.ət/' },
  { topic: 'food', term: 'butter', translation: 'сливочное масло', transcription: '/ˈbʌt.ər/' },
  { topic: 'food', term: 'pepper', translation: 'перец', transcription: '/ˈpep.ər/' },
  { topic: 'travel', term: 'ticket', translation: 'билет', transcription: '/ˈtɪk.ɪt/', example: 'I bought a ticket to London.' },
  { topic: 'travel', term: 'luggage', translation: 'багаж', transcription: '/ˈlʌɡ.ɪdʒ/' },
  { topic: 'travel', term: 'departure', translation: 'отправление', transcription: '/dɪˈpɑː.tʃər/' },
  { topic: 'travel', term: 'arrival', translation: 'прибытие', transcription: '/əˈraɪ.vəl/', example: 'The arrival time is 6 pm.' },
  { topic: 'travel', term: 'passport', translation: 'паспорт', transcription: '/ˈpɑːs.pɔːt/' },
  { topic: 'travel', term: 'booking', translation: 'бронирование', transcription: '/ˈbʊk.ɪŋ/' },
];

export interface SeedTest {
  key: string;
  topic: string;
  title: string;
  settings: TestSettings;
  /** Fixed part, in order (selection mode "fixed" or "mixed"). */
  questions?: string[];
}

export const TESTS: SeedTest[] = [
  {
    key: 'js-basics',
    topic: 'js',
    title: 'Основы JavaScript',
    settings: {
      selection: { mode: 'fixed' },
      showAnswer: 'after_each',
      timeLimitSec: null,
      shuffleQuestions: false,
      shuffleOptions: true,
    },
    questions: ['js-typeof-null', 'js-let-var', 'js-map', 'js-float'],
  },
  {
    key: 'prog-blitz',
    topic: 'prog',
    title: 'Программирование: блиц',
    settings: {
      selection: { mode: 'random', count: 5, includeSubtopics: true },
      showAnswer: 'at_end',
      timeLimitSec: 300,
      shuffleQuestions: true,
      shuffleOptions: true,
    },
  },
  {
    key: 'sql-basics',
    topic: 'sql',
    title: 'SQL: основы',
    settings: {
      selection: { mode: 'mixed', randomCount: 2, includeSubtopics: false },
      showAnswer: 'at_end',
      timeLimitSec: null,
      shuffleQuestions: false,
      shuffleOptions: true,
    },
    questions: ['sql-distinct', 'sql-having'],
  },
  {
    key: 'food-en-ru',
    topic: 'food',
    title: 'Еда: английский → русский',
    settings: {
      selection: { mode: 'random', count: 6, includeSubtopics: false },
      showAnswer: 'after_each',
      timeLimitSec: null,
      shuffleQuestions: true,
      shuffleOptions: true,
      direction: 'forward',
    },
  },
  {
    key: 'travel-both',
    topic: 'travel',
    title: 'Путешествия: в обе стороны',
    settings: {
      selection: { mode: 'random', count: 5, includeSubtopics: false },
      showAnswer: 'after_each',
      timeLimitSec: 120,
      shuffleQuestions: true,
      shuffleOptions: true,
      direction: 'both',
    },
  },
];

export interface SeedAttempt {
  user: UserKey;
  test: string;
  daysAgo: number;
  /** Chance of a correct answer: lets the score grow over time. */
  skill: number;
  /** How many items get answered; default all (a finished attempt). */
  answered?: number;
}

export const ATTEMPTS: SeedAttempt[] = [
  { user: 'student', test: 'js-basics', daysAgo: 9, skill: 0.45 },
  { user: 'student', test: 'food-en-ru', daysAgo: 7, skill: 0.6 },
  { user: 'student', test: 'prog-blitz', daysAgo: 6, skill: 0.55 },
  { user: 'student', test: 'js-basics', daysAgo: 4, skill: 0.75 },
  { user: 'student', test: 'food-en-ru', daysAgo: 2, skill: 0.8 },
  { user: 'student', test: 'travel-both', daysAgo: 1, skill: 0.65 },
  { user: 'student', test: 'sql-basics', daysAgo: 0, skill: 0.9 },
  { user: 'student', test: 'food-en-ru', daysAgo: 0, skill: 0.85, answered: 2 }, // in progress
  { user: 'admin', test: 'js-basics', daysAgo: 3, skill: 1 },
];

/** Leitner: days until the next review for boxes 1..5. */
export const LEITNER_INTERVAL_DAYS = [1, 2, 4, 8, 16] as const;
