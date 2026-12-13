/**
 * Wellness library content.
 *
 * Article text supplied by Niyi (expanded from the original six articles,
 * with fourteen additions). Kept faithful to the source; health claims are
 * exactly as written there. Saved/read state lives in localStorage for now
 * (on-device only — account sync would need a new table).
 */

export type ArticleCategory = "Mindset" | "Body" | "Food" | "Mind" | "Rest";

export interface Article {
  slug: string;
  title: string;
  category: ArticleCategory;
  readMinutes: number;
  paragraphs: string[];
  tryItToday: string;
}

export const ARTICLE_CATEGORIES: ArticleCategory[] = [
  "Mindset",
  "Body",
  "Food",
  "Mind",
  "Rest",
];

export const ARTICLES_DISCLAIMER =
  "The Healthy Habits Tracker provides general wellness and educational information. It is not a substitute for professional medical advice, diagnosis or treatment.";

export const ARTICLES: Article[] = [
  {
    slug: "why-small-habits-beat-big-resolutions",
    title: "Why small habits beat big resolutions",
    category: "Mindset",
    readMinutes: 2,
    paragraphs: [
      "Big resolutions are exciting, but small, consistent actions are often easier to maintain. When we set goals that require too much effort at once, we can quickly become overwhelmed and lose motivation. Small habits remove that pressure by making progress feel achievable, even on our busiest days.",
      "Instead of trying to transform your entire lifestyle overnight, focus on simple actions you can repeat. Drink a glass of water after waking up, read a few pages of a book, take a short walk, or spend a few minutes reflecting on your day.",
      "Over time, these actions become familiar parts of your routine. As your confidence grows, you can gradually build on them.",
      "Remember that missing a day does not erase your progress. Healthy habits are about consistency over time, not perfection every day.",
    ],
    tryItToday:
      "Choose one habit that takes less than five minutes and attach it to something you already do every day.",
  },
  {
    slug: "hydration-the-easiest-win-of-the-day",
    title: "Hydration: the easiest win of the day",
    category: "Body",
    readMinutes: 2,
    paragraphs: [
      "Water plays an important role in almost everything your body does. It helps regulate body temperature, supports digestion, cushions your joints and allows your body to function normally. Dehydration can also contribute to headaches, tiredness and difficulty concentrating.",
      "One of the easiest ways to improve your hydration habits is to make water more accessible. Keep a reusable bottle on your desk, beside your bed or in your bag. Having water within reach makes it easier to drink regularly throughout the day.",
      "Build hydration into your existing routines by drinking water when you wake up, during meals and after physical activity. If plain water feels boring, try adding lemon, cucumber, strawberries or mint.",
      "Everyone's hydration needs are different depending on age, activity levels, weather and other factors. Pay attention to your body's needs rather than forcing yourself to reach an arbitrary number.",
    ],
    tryItToday:
      "Fill a reusable water bottle in the morning and keep it somewhere visible.",
  },
  {
    slug: "movement-snacks-exercise-without-the-gym",
    title: "Movement snacks: exercise without the gym",
    category: "Body",
    readMinutes: 2,
    paragraphs: [
      "Being physically active does not always require a gym membership, expensive equipment or a long workout. Small periods of movement throughout the day can contribute to better physical and mental well-being.",
      "Movement snacks are short bursts of physical activity that fit naturally into your schedule. They might include walking after lunch, dancing to your favourite song, stretching between tasks, taking the stairs or playing outside.",
      "Regular movement can support stronger muscles and bones, cardiovascular health, better sleep and improved mood. Breaking up long periods of sitting is also a useful habit.",
      "The key is to find activities you genuinely enjoy. Movement should be something you look forward to, rather than something you feel forced to complete.",
      "Start with short sessions and gradually build towards an activity routine appropriate for your age and abilities.",
    ],
    tryItToday:
      "Find three opportunities to move for five minutes throughout your day.",
  },
  {
    slug: "building-a-plate-that-keeps-you-full",
    title: "Building a plate that keeps you full",
    category: "Food",
    readMinutes: 2,
    paragraphs: [
      "Eating well is about giving your body the nourishment it needs to learn, work, grow and enjoy everyday activities. A balanced meal combines different types of nutrients that work together to support your health.",
      "Protein-rich foods such as eggs, fish, beans and chicken help support growth and repair. Whole grains and starchy vegetables provide energy, while fruits and vegetables supply fibre, vitamins and minerals. Healthy fats from foods such as avocados, nuts and olive oil also play important roles in the body.",
      "You do not need complicated recipes or expensive ingredients to build a nourishing meal. Rice with vegetables and beans, oatmeal with fruit and nuts, or a sandwich with eggs and vegetables can all be practical options.",
      "Focus on variety, enjoyment and eating enough to meet your body's needs. Healthy eating does not mean completely avoiding your favourite foods.",
    ],
    tryItToday: "Add a fruit or vegetable to a meal you already enjoy.",
  },
  {
    slug: "sunlight-fresh-air-and-your-body-clock",
    title: "Sunlight, fresh air, and your body clock",
    category: "Mind",
    readMinutes: 2,
    paragraphs: [
      "Your body has an internal clock, known as the circadian rhythm, which helps regulate when you feel awake and when you feel sleepy. Natural daylight is one of the signals that helps keep this clock working consistently.",
      "Getting outside in the morning can help your body recognise that the day has started. Spending time outdoors also creates opportunities to move, enjoy nature and take a break from screens.",
      "You do not need to plan a long outdoor adventure. Eating breakfast outside, walking around your neighbourhood or spending a few minutes in the garden can be simple ways to enjoy daylight.",
      "On days when the weather is unpleasant, opening your curtains and spending time near a bright window may be a helpful alternative, although outdoor daylight is generally brighter.",
      "Remember to protect your skin and eyes from excessive sun exposure.",
    ],
    tryItToday:
      "Spend ten minutes outside in the morning, if the weather and surroundings are safe.",
  },
  {
    slug: "the-wind-down-hour-sleep-starts-before-bed",
    title: "The wind-down hour: sleep starts before bed",
    category: "Rest",
    readMinutes: 2,
    paragraphs: [
      "Quality sleep is one of the foundations of a healthy lifestyle. It supports memory, concentration, emotional well-being, growth and physical recovery. However, falling asleep can become difficult when your mind is still busy processing the day's activities.",
      "A wind-down routine creates a gentle transition between daytime responsibilities and nighttime rest. Start by reducing bright lights, putting away distracting devices and creating a comfortable sleeping environment.",
      "Choose calming activities such as reading, journaling, listening to relaxing music, praying or taking a warm shower. Preparing your clothes and organising your belongings for the next day can also help reduce unnecessary worries at bedtime.",
      "A reasonably consistent bedtime and wake-up time can help regulate your natural sleep rhythm. Make sure your schedule allows enough sleep for your age and individual needs.",
      "Rest is not a reward you must earn after being productive. It is an essential part of staying healthy.",
    ],
    tryItToday:
      "Create a relaxing, screen-free routine for the final 30 minutes before bed.",
  },
  {
    slug: "habit-stacking-make-healthy-choices-automatic",
    title: "Habit stacking: make healthy choices automatic",
    category: "Mindset",
    readMinutes: 2,
    paragraphs: [
      "One of the easiest ways to develop a new habit is to connect it to an existing one. This technique is called habit stacking. Instead of relying entirely on reminders or motivation, you use something you already do as a signal to begin your new habit.",
      "For example, after brushing your teeth, do a gentle stretch. After eating breakfast, fill your water bottle. After finishing dinner, prepare for tomorrow.",
      "The more naturally a habit fits into your existing routine, the easier it becomes to remember. Start with one combination rather than trying to change everything at once.",
    ],
    tryItToday:
      'Complete this sentence: "After I do ______, I will do ______."',
  },
  {
    slug: "progress-not-perfection",
    title: "Progress, not perfection",
    category: "Mindset",
    readMinutes: 2,
    paragraphs: [
      "A missed habit does not mean you have failed. Life is unpredictable, and some days will be more challenging than others. What matters is how you respond when things do not go according to plan.",
      "Instead of abandoning your routine after a difficult day, ask yourself what made the habit difficult. Was it your schedule, your energy levels or simply forgetting? Understanding the obstacle can help you make the habit more manageable.",
      "Your habit tracker is a tool for encouragement, not judgement. Every completed habit represents an effort towards taking better care of yourself.",
      "Celebrate your progress, learn from setbacks and give yourself permission to begin again.",
    ],
    tryItToday:
      "Write down one positive change you have made recently, no matter how small.",
  },
  {
    slug: "the-power-of-a-positive-morning-routine",
    title: "The power of a positive morning routine",
    category: "Mindset",
    readMinutes: 2,
    paragraphs: [
      "The way you begin your morning can influence how prepared you feel for the rest of the day. A simple morning routine creates structure and gives you an opportunity to focus before your responsibilities begin.",
      "Rather than immediately checking notifications, consider drinking water, opening your curtains, making your bed, stretching or taking a moment to reflect.",
      "Your morning routine does not need to be an hour long. Even a few intentional minutes can help you feel more organised and prepared.",
      "Avoid comparing your routine to someone else's. The best morning routine is one that fits your lifestyle and supports your well-being.",
    ],
    tryItToday:
      "Choose three simple activities to include in tomorrow morning's routine.",
  },
  {
    slug: "digital-balance-taking-a-break-from-screens",
    title: "Digital balance: taking a break from screens",
    category: "Mind",
    readMinutes: 2,
    paragraphs: [
      "Technology helps us learn, communicate, work and stay entertained. However, constantly switching between notifications, videos and messages can make it difficult to concentrate or relax.",
      "Creating intentional breaks from screens gives you more opportunities to connect with people, enjoy your surroundings and participate in activities away from technology.",
      "Consider establishing screen-free moments during meals, family time or your bedtime routine. You can also turn off unnecessary notifications to reduce distractions.",
      "Digital balance is not about completely removing technology from your life. It is about using it intentionally rather than allowing it to control every available moment.",
    ],
    tryItToday:
      "Spend 20 minutes doing an enjoyable activity without a screen.",
  },
  {
    slug: "gratitude-noticing-the-good-in-every-day",
    title: "Gratitude: noticing the good in every day",
    category: "Mind",
    readMinutes: 2,
    paragraphs: [
      "It is easy to become so focused on responsibilities and challenges that we overlook the positive things happening around us. Practising gratitude encourages us to recognise and appreciate those moments.",
      "Gratitude can be as simple as appreciating a delicious meal, a conversation with a friend, an opportunity to learn or the support of someone who cares about you.",
      "Keeping a gratitude journal can help you develop this habit. At the end of each day, write down a few things you are thankful for and why they mattered.",
      "Being grateful does not mean ignoring difficult experiences. It means recognising that meaningful and positive moments can exist even during challenging seasons.",
    ],
    tryItToday: "Write down three things you are thankful for.",
  },
  {
    slug: "managing-stress-before-it-builds-up",
    title: "Managing stress before it builds up",
    category: "Mind",
    readMinutes: 2,
    paragraphs: [
      "Stress is a natural part of life, but managing it regularly is important for your emotional and physical well-being. Responsibilities, deadlines and unexpected changes can sometimes leave you feeling overwhelmed.",
      "Learning to recognise your stress signals can help you respond early. You might notice tense muscles, irritability, difficulty concentrating or trouble sleeping.",
      "Healthy ways to manage stress include taking a walk, listening to music, praying, writing down your thoughts, enjoying a hobby or talking to someone you trust.",
      "You do not have to solve every problem at once. Breaking responsibilities into smaller, manageable tasks can make them feel less overwhelming.",
      "If stress regularly interferes with your daily life, consider seeking support from a trusted person or qualified professional.",
    ],
    tryItToday:
      "Set aside five minutes for an activity that helps you feel calm.",
  },
  {
    slug: "eat-the-rainbow-adding-variety-to-your-meals",
    title: "Eat the rainbow: adding variety to your meals",
    category: "Food",
    readMinutes: 2,
    paragraphs: [
      "Fruits and vegetables come in many different colours, flavours and textures. Eating a variety of them helps provide your body with different vitamins, minerals and other beneficial nutrients.",
      "Red strawberries, orange carrots, green spinach, purple cabbage and yellow peppers are just a few examples of colourful foods you can enjoy.",
      "You do not need to include every colour in every meal. Instead, aim to enjoy a variety of foods throughout the week. Frozen and fresh produce can both be nutritious options.",
      "Make healthy eating an opportunity to discover new flavours rather than a list of strict rules.",
    ],
    tryItToday:
      "Include three different colours of fruits or vegetables in your meals or snacks.",
  },
  {
    slug: "healthy-eating-starts-with-preparation",
    title: "Healthy eating starts with preparation",
    category: "Food",
    readMinutes: 2,
    paragraphs: [
      "Busy schedules can make it difficult to decide what to eat, especially when you are already hungry. Preparing ahead can make nourishing meals and snacks more convenient.",
      "Simple preparation might include washing fruit, organising ingredients, packing lunch or planning a few meals for the upcoming week.",
      "You do not need to spend an entire afternoon cooking. Preparing even one ingredient in advance can make your next meal easier.",
      "Keep a selection of enjoyable and nourishing foods available, such as fruit, yoghurt, whole-grain crackers and other foods that suit your preferences and dietary needs.",
    ],
    tryItToday: "Prepare one meal or snack for tomorrow.",
  },
  {
    slug: "stretch-move-and-reset",
    title: "Stretch, move and reset",
    category: "Body",
    readMinutes: 2,
    paragraphs: [
      "Spending long periods sitting at a desk, studying or using a computer can leave your body feeling stiff and uncomfortable. Regular movement breaks provide an opportunity to change positions and relax tight muscles.",
      "Simple movements such as shoulder rolls, gentle stretches and walking around the room can help you feel more comfortable.",
      "Stretching should feel comfortable and controlled. Avoid forcing your body into uncomfortable positions or continuing movements that cause pain.",
      "Try connecting movement breaks to natural transitions in your day, such as finishing an assignment, completing a meeting or taking a lunch break.",
    ],
    tryItToday:
      "Take a gentle movement break between two of your daily tasks.",
  },
  {
    slug: "personal-hygiene-small-routines-that-protect-your-health",
    title: "Personal hygiene: small routines that protect your health",
    category: "Body",
    readMinutes: 2,
    paragraphs: [
      "Personal hygiene is an important part of caring for yourself and the people around you. Everyday habits such as washing your hands, brushing your teeth, bathing and wearing clean clothes help maintain your health and comfort.",
      "Wash your hands regularly, especially before eating and after using the bathroom. Brush your teeth twice a day and maintain a regular personal care routine.",
      "Having a consistent morning and evening hygiene routine can make these responsibilities easier to remember.",
      "Personal care is not just about appearance. It is about protecting your health and feeling comfortable in your everyday life.",
    ],
    tryItToday:
      "Create a simple morning and evening personal hygiene checklist.",
  },
  {
    slug: "rest-is-productive-too",
    title: "Rest is productive too",
    category: "Rest",
    readMinutes: 2,
    paragraphs: [
      "In a world that often celebrates being busy, it can be easy to forget the importance of rest. Your body and mind need opportunities to recover from physical activity, responsibilities and daily challenges.",
      "Rest is more than sleeping. It can include enjoying a hobby, spending quiet time alone, listening to music or taking a break from demanding tasks.",
      "Giving yourself time to recover can help you return to your responsibilities feeling more refreshed. You do not have to complete every item on your to-do list before allowing yourself a break.",
      "A healthy lifestyle includes both activity and recovery.",
    ],
    tryItToday: "Schedule a short period of uninterrupted relaxation.",
  },
  {
    slug: "healthy-relationships-are-healthy-habits",
    title: "Healthy relationships are healthy habits",
    category: "Mind",
    readMinutes: 2,
    paragraphs: [
      "Health is not limited to what you eat, how much you move or how well you sleep. Meaningful relationships also contribute to emotional and social well-being.",
      "Spending quality time with family, friends and supportive communities can help create a sense of belonging. Small actions such as checking on someone, expressing appreciation or offering encouragement can strengthen those connections.",
      "Healthy relationships involve kindness, honesty, respect and appropriate boundaries. It is equally important to communicate your needs and ask for help when necessary.",
      "Make connecting with others an intentional part of your routine.",
    ],
    tryItToday:
      "Encourage someone, express your appreciation or have a meaningful conversation.",
  },
  {
    slug: "design-your-environment-for-success",
    title: "Design your environment for success",
    category: "Mindset",
    readMinutes: 2,
    paragraphs: [
      "Your surroundings can make healthy habits easier or more difficult. A water bottle within reach encourages hydration, while a book beside your bed reminds you to read.",
      "Instead of relying entirely on willpower, arrange your environment to support the choices you want to make. Place your walking shoes near the door, prepare your belongings the night before or keep your workspace organised.",
      "You can also reduce distractions by putting unnecessary devices away during focused activities.",
      "Small changes to your surroundings can make a surprising difference in how easily you remember and complete your habits.",
    ],
    tryItToday:
      "Make one change to your environment that supports a habit you want to develop.",
  },
  {
    slug: "the-weekly-reset-reflect-learn-and-prepare",
    title: "The weekly reset: reflect, learn and prepare",
    category: "Mindset",
    readMinutes: 2,
    paragraphs: [
      "Taking a few minutes at the end of each week to reflect on your habits can help you understand what is working and what needs improvement.",
      "Review your habit tracker and notice patterns. Which habits were easiest to complete? Which ones were difficult? Were there particular days when your schedule became overwhelming?",
      "Use this information to adjust your goals for the following week. You may discover that a habit works better at a different time of day or that you need a simpler routine.",
      "A weekly reset is not about criticising your performance. It is an opportunity to recognise your achievements and prepare for another week of growth.",
    ],
    tryItToday:
      "Identify one success, one challenge and one improvement for the upcoming week.",
  },
];

export function getArticle(slug: string): Article | undefined {
  return ARTICLES.find((a) => a.slug === slug);
}

/** Deterministic article of the day: day-of-year mod article count. */
export function articleOfTheDay(date = new Date()): Article {
  const start = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor(
    (date.getTime() - start.getTime()) / 86_400_000,
  );
  return ARTICLES[dayOfYear % ARTICLES.length];
}

/* ---------- Saved / read state (localStorage, on-device only) ---------- */

// CB-06: saved/read state is namespaced per identity (guest vs account),
// like the habit store. Legacy global keys migrate into the guest namespace.
import { storeNamespace } from "./habits";
const savedKey = () =>
  `hht-saved-articles:${storeNamespace() ?? "guest"}`;
const readKey = () => `hht-read-articles:${storeNamespace() ?? "guest"}`;
function migrateLegacyKeys() {
  try {
    for (const [legacy, next] of [
      ["hht-saved-articles", "hht-saved-articles:guest"],
      ["hht-read-articles", "hht-read-articles:guest"],
    ] as const) {
      const value = window.localStorage.getItem(legacy);
      if (value !== null && window.localStorage.getItem(next) === null) {
        window.localStorage.setItem(next, value);
      }
      if (value !== null) window.localStorage.removeItem(legacy);
    }
  } catch {
    // ignore
  }
}

function loadSlugs(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === "string")
      : [];
  } catch {
    return [];
  }
}

function storeSlugs(key: string, slugs: string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(slugs));
  } catch {
    // Storage unavailable (private mode etc.) — state just won't persist.
  }
}

export function loadSavedSlugs(): string[] {
  migrateLegacyKeys();
  return loadSlugs(savedKey());
}

export function loadReadSlugs(): string[] {
  migrateLegacyKeys();
  return loadSlugs(readKey());
}

export function toggleSavedSlug(slug: string): string[] {
  const current = loadSavedSlugs();
  const next = current.includes(slug)
    ? current.filter((s) => s !== slug)
    : [...current, slug];
  storeSlugs(savedKey(), next);
  return next;
}

export function toggleReadSlug(slug: string): string[] {
  const current = loadReadSlugs();
  const next = current.includes(slug)
    ? current.filter((s) => s !== slug)
    : [...current, slug];
  storeSlugs(readKey(), next);
  return next;
}

/** Editorial "Add to my habits" suggestion per article (Phase 1). */
export interface HabitSuggestion {
  name: string;
  icon: string;
  category: "Mindset" | "Body" | "Food" | "Mind" | "Rest" | "Heart";
}
export const HABIT_SUGGESTIONS: Record<string, HabitSuggestion> = {
  "why-small-habits-beat-big-resolutions": { name: "One tiny healthy action", icon: "sprout", category: "Mindset" },
  "hydration-the-easiest-win-of-the-day": { name: "Refill my water bottle", icon: "glass-water", category: "Body" },
  "movement-snacks-exercise-without-the-gym": { name: "5-minute movement snack", icon: "footprints", category: "Body" },
  "building-a-plate-that-keeps-you-full": { name: "Fruit or veg with a meal", icon: "apple", category: "Food" },
  "sunlight-fresh-air-and-your-body-clock": { name: "Morning sunlight outside", icon: "sun", category: "Body" },
  "the-wind-down-hour-sleep-starts-before-bed": { name: "Wind down before bed", icon: "moon", category: "Rest" },
  "habit-stacking-make-healthy-choices-automatic": { name: "Stack a habit on my routine", icon: "calendar-check", category: "Mindset" },
  "progress-not-perfection": { name: "Note one small win", icon: "star", category: "Mindset" },
  "the-power-of-a-positive-morning-routine": { name: "Calm morning start", icon: "sun", category: "Mindset" },
  "digital-balance-taking-a-break-from-screens": { name: "Screen-free break", icon: "leaf", category: "Mind" },
  "gratitude-noticing-the-good-in-every-day": { name: "Three things I'm thankful for", icon: "heart", category: "Heart" },
  "managing-stress-before-it-builds-up": { name: "Slow breathing reset", icon: "wind", category: "Mind" },
  "eat-the-rainbow-adding-variety-to-your-meals": { name: "Eat a new colour today", icon: "carrot", category: "Food" },
  "healthy-eating-starts-with-preparation": { name: "Prep one healthy snack", icon: "utensils", category: "Food" },
  "stretch-move-and-reset": { name: "Stretch and reset", icon: "person-standing", category: "Body" },
  "personal-hygiene-small-routines-that-protect-your-health": { name: "Brush and floss", icon: "sparkles", category: "Body" },
  "rest-is-productive-too": { name: "Uninterrupted rest break", icon: "bed", category: "Rest" },
  "healthy-relationships-are-healthy-habits": { name: "Message someone I care about", icon: "message-circle", category: "Heart" },
  "design-your-environment-for-success": { name: "Set up tomorrow's healthy cue", icon: "target", category: "Mindset" },
  "the-weekly-reset-reflect-learn-and-prepare": { name: "Weekly reset and reflect", icon: "notebook-pen", category: "Mindset" },
};

/** RC-10: guest-history deletion must also clear guest article state. */
export function clearGuestArticleState(): void {
  try {
    window.localStorage.removeItem("hht-saved-articles:guest");
    window.localStorage.removeItem("hht-read-articles:guest");
    window.localStorage.removeItem("hht-saved-articles");
    window.localStorage.removeItem("hht-read-articles");
  } catch {
    // ignore
  }
}
