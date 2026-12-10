import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";

const ARTICLES = [
  {
    title: "Why small habits beat big resolutions",
    category: "Mindset",
    body: "A habit you can do on your worst day is worth more than a huge goal you abandon by February. Seven small daily check-offs work because each one is easy to start, easy to finish, and satisfying to tick. When a day goes wrong, shrink the habit instead of skipping it: one glass of water, a two-minute walk, one page of reading. Keeping the chain alive matters more than making every link perfect.",
  },
  {
    title: "Hydration: the easiest win of the day",
    category: "Body",
    body: "Thirst is often mistaken for tiredness or hunger. Keeping a bottle where you can see it — on your desk, by your bed, in your bag — removes the decision entirely. A good simple target is a glass of water with each meal and one when you wake up. If plain water is boring, add lemon, cucumber, or mint.",
  },
  {
    title: "Movement snacks: exercise without the gym",
    category: "Body",
    body: "You don't need an hour-long workout to benefit from movement. Short bursts — a brisk walk after lunch, stairs instead of the lift, stretching while the kettle boils — add up across the day and are much easier to stick with. Aim for at least 20 active minutes total, in whatever pieces fit your schedule.",
  },
  {
    title: "Building a plate that keeps you full",
    category: "Food",
    body: "Meals that combine protein, fibre, and healthy fats keep energy steady and cravings quiet. A simple template: half vegetables, a palm-sized portion of protein, and a fist-sized portion of whole grains or starchy vegetables. Adding one fruit or vegetable to a meal you already eat is a great first step.",
  },
  {
    title: "Sunlight, fresh air, and your body clock",
    category: "Mind",
    body: "Daylight in the morning helps set your body clock, which improves both daytime alertness and night-time sleep. Even ten minutes outside — a walk to the shop counts — is better than none. If the weather is awful, sit near the brightest window you have while you eat breakfast.",
  },
  {
    title: "The wind-down hour: sleep starts before bed",
    category: "Rest",
    body: "Falling asleep is easier when your brain gets a clear signal that the day is ending. Dim the lights, put screens away 30 minutes before bed, and do something calm and repeatable: a shower, stretching, reading, or planning tomorrow. Keeping the same wake-up time every day helps more than any single trick.",
  },
];

export default function Articles() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Wellness articles</h1>
      <p className="mt-1 text-muted-foreground">
        Short reads behind each of your seven daily habits.
      </p>
      <img
        src="/wellness-illustration.png"
        alt="Wellness illustration"
        className="mt-6 w-full rounded-xl border object-cover"
      />
      <Accordion type="single" collapsible className="mt-6">
        {ARTICLES.map((article) => (
          <AccordionItem key={article.title} value={article.title}>
            <AccordionTrigger>
              <span className="flex items-center gap-2 text-left">
                {article.title}
                <Badge variant="secondary">{article.category}</Badge>
              </span>
            </AccordionTrigger>
            <AccordionContent className="text-muted-foreground">
              {article.body}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
}
