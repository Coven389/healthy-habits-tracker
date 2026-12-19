import { useMemo, useState } from "react";
import { Link, useParams } from "wouter";
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { HabitEditor } from "@/components/habit-editor";
import { useHabits } from "@/hooks/use-habits";
import { habitState } from "@/lib/habits";
import {
  ARTICLE_CATEGORIES,
  ARTICLES,
  ARTICLES_DISCLAIMER,
  HABIT_SUGGESTIONS,
  getArticle,
  loadReadSlugs,
  loadSavedSlugs,
  toggleReadSlug,
  toggleSavedSlug,
  type Article,
  type ArticleCategory,
} from "@/lib/articles";

type CategoryFilter = "All" | ArticleCategory;

function AddToHabits({ article }: { article: Article }) {
  const { store, setHabitState } = useHabits();
  const [editorOpen, setEditorOpen] = useState(false);
  const suggestion = HABIT_SUGGESTIONS[article.slug];
  if (!suggestion) return null;
  const existing = store.habits.find((h) => h.sourceKey === article.slug);
  const state = existing ? habitState(existing) : null;
  return (
    <>
      {existing && state === "active" ? (
        <Button variant="outline" disabled data-testid="button-article-habit-added">
          <CheckCircle2 className="mr-2 h-4 w-4" /> Added to my habits
        </Button>
      ) : existing ? (
        <Button
          variant="outline"
          onClick={() => setHabitState(existing.id, "active")}
          data-testid="button-article-habit-restore"
        >
          <Plus className="mr-2 h-4 w-4" />
          {state === "paused" ? "Resume this habit" : "Restore this habit"}
        </Button>
      ) : (
        <Button
          variant="outline"
          onClick={() => setEditorOpen(true)}
          data-testid="button-article-add-habit"
        >
          <Plus className="mr-2 h-4 w-4" /> Add to my habits
        </Button>
      )}
      <HabitEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        habit={null}
        prefill={{
          name: suggestion.name,
          description: article.tryItToday,
          icon: suggestion.icon,
          category: suggestion.category,
          source: "article",
          sourceKey: article.slug,
        }}
      />
    </>
  );
}

function useArticleState() {
  const [saved, setSaved] = useState<string[]>(() => loadSavedSlugs());
  const [read, setRead] = useState<string[]>(() => loadReadSlugs());
  return {
    saved,
    read,
    toggleSaved: (slug: string) => setSaved(toggleSavedSlug(slug)),
    toggleRead: (slug: string) => setRead(toggleReadSlug(slug)),
  };
}

function ArticleCard({
  article,
  isSaved,
  isRead,
  onToggleSaved,
}: {
  article: Article;
  isSaved: boolean;
  isRead: boolean;
  onToggleSaved: (slug: string) => void;
}) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{article.category}</Badge>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Clock className="h-3 w-3" /> {article.readMinutes} min read
          </span>
          {isRead && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <CheckCircle2 className="h-3 w-3 text-primary" /> Read
            </span>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto"
            aria-label={isSaved ? `Remove saved article: ${article.title}` : `Save article: ${article.title}`}
            aria-pressed={isSaved}
            onClick={() => onToggleSaved(article.slug)}
            data-testid={`button-save-${article.slug}`}
          >
            {isSaved ? (
              <BookmarkCheck className="h-4 w-4 text-primary" />
            ) : (
              <Bookmark className="h-4 w-4" />
            )}
          </Button>
        </div>
        <CardTitle as="h2" className="text-base leading-snug">
          <Link
            href={`/articles/${article.slug}`}
            className="hover:underline"
            data-testid={`link-article-${article.slug}`}
          >
            {article.title}
          </Link>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <CardDescription className="line-clamp-3">
          {article.paragraphs[0]}
        </CardDescription>
        <Button asChild variant="ghost" className="mt-auto px-0 pt-3 self-start">
          <Link href={`/articles/${article.slug}`}>Read article</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export default function Articles() {
  const { saved, read, toggleSaved } = useArticleState();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("All");
  const [savedOnly, setSavedOnly] = useState(false);

  const counts = useMemo(() => {
    const map = new Map<ArticleCategory, number>();
    for (const a of ARTICLES)
      map.set(a.category, (map.get(a.category) ?? 0) + 1);
    return map;
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ARTICLES.filter((a) => {
      if (category !== "All" && a.category !== category) return false;
      if (savedOnly && !saved.includes(a.slug)) return false;
      if (!q) return true;
      const haystack = [a.title, a.category, a.tryItToday, ...a.paragraphs]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [query, category, savedOnly, saved]);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Wellness library</h1>
      <p className="mt-1 text-muted-foreground">
        {ARTICLES.length} short reads on why each habit matters, how to fit
        it into everyday life, and one small action to try today.
        {read.length > 0 &&
          ` You've read ${read.length} of ${ARTICLES.length}.`}
      </p>
      <div className="relative mt-6">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search articles by topic or keyword…"
          className="pl-9"
          aria-label="Search articles"
          data-testid="input-article-search"
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {(["All", ...ARTICLE_CATEGORIES] as CategoryFilter[]).map((c) => (
          <Button
            key={c}
            size="sm"
            variant={category === c ? "default" : "outline"}
            aria-pressed={category === c}
            onClick={() => setCategory(c)}
            data-testid={`filter-category-${c.toLowerCase()}`}
          >
            {c} ({c === "All" ? ARTICLES.length : counts.get(c) ?? 0})
          </Button>
        ))}
        <Button
          size="sm"
          variant={savedOnly ? "default" : "outline"}
          aria-pressed={savedOnly}
          onClick={() => setSavedOnly((v) => !v)}
          data-testid="filter-saved"
        >
          <Bookmark className="mr-1 h-3.5 w-3.5" />
          Saved ({saved.length})
        </Button>
      </div>

      {visible.length === 0 ? (
        <p className="mt-8 text-muted-foreground" role="status">
          {savedOnly && saved.length === 0
            ? "No saved articles yet — tap the bookmark on any article to save it here."
            : "No articles match your search. Try a different keyword or category."}
        </p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {visible.map((article) => (
            <ArticleCard
              key={article.slug}
              article={article}
              isSaved={saved.includes(article.slug)}
              isRead={read.includes(article.slug)}
              onToggleSaved={toggleSaved}
            />
          ))}
        </div>
      )}

      <p className="mt-10 border-t pt-4 text-xs text-muted-foreground">
        {ARTICLES_DISCLAIMER}
      </p>
    </div>
  );
}

export function ArticleReader() {
  const params = useParams<{ slug: string }>();
  const article = params.slug ? getArticle(params.slug) : undefined;
  const { saved, read, toggleSaved, toggleRead } = useArticleState();

  if (!article) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-6">
        <h1 className="text-2xl font-bold tracking-tight">
          Article not found
        </h1>
        <p className="mt-1 text-muted-foreground">
          That article doesn't exist in the library.
        </p>
        <Button asChild className="mt-6">
          <Link href="/articles">Back to the wellness library</Link>
        </Button>
      </div>
    );
  }

  const isSaved = saved.includes(article.slug);
  const isRead = read.includes(article.slug);
  const related = ARTICLES.filter(
    (a) => a.category === article.category && a.slug !== article.slug,
  ).slice(0, 3);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/articles">
          <ArrowLeft className="mr-1 h-4 w-4" /> Wellness library
        </Link>
      </Button>

      <div className="mt-4 flex items-center gap-2">
        <Badge variant="secondary">{article.category}</Badge>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="h-3 w-3" /> {article.readMinutes} min read
        </span>
        {isRead && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <CheckCircle2 className="h-3 w-3 text-primary" /> Read
          </span>
        )}
      </div>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">
        {article.title}
      </h1>

      <div className="mt-6 space-y-4 leading-relaxed text-foreground/90">
        {article.paragraphs.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>

      <Card className="mt-8 border-primary/40 bg-primary/5">
        <CardHeader className="pb-2">
          <CardTitle as="h2" className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" /> Try it today
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p>{article.tryItToday}</p>
        </CardContent>
      </Card>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button
          variant={isSaved ? "default" : "outline"}
          aria-pressed={isSaved}
          onClick={() => toggleSaved(article.slug)}
          data-testid="button-toggle-saved"
        >
          {isSaved ? (
            <BookmarkCheck className="mr-2 h-4 w-4" />
          ) : (
            <Bookmark className="mr-2 h-4 w-4" />
          )}
          {isSaved ? "Saved" : "Save article"}
        </Button>
        <Button
          variant={isRead ? "default" : "outline"}
          aria-pressed={isRead}
          onClick={() => toggleRead(article.slug)}
          data-testid="button-toggle-read"
        >
          <CheckCircle2 className="mr-2 h-4 w-4" />
          {isRead ? "Read" : "Mark as read"}
        </Button>
        <AddToHabits article={article} />
      </div>

      {related.length > 0 && (
        <>
          <h2 className="mt-10 text-lg font-semibold">
            More in {article.category}
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {related.map((rel) => (
              <ArticleCard
                key={rel.slug}
                article={rel}
                isSaved={saved.includes(rel.slug)}
                isRead={read.includes(rel.slug)}
                onToggleSaved={toggleSaved}
              />
            ))}
          </div>
        </>
      )}

      <p className="mt-10 border-t pt-4 text-xs text-muted-foreground">
        {ARTICLES_DISCLAIMER}
      </p>
    </div>
  );
}
