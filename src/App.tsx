import { useState, useEffect, createContext, useContext, useCallback, useMemo } from 'react';
import { 
  Search, Moon, Sun, Monitor, Home, Bookmark, History, Menu, X, 
  Heart, ChevronUp, ChevronDown, ChevronLeft, ChevronRight,
  BookOpen, Clock, Star, Grid, Settings,
  ArrowLeft, Loader2
} from 'lucide-react';

// ==================== TYPES ====================
interface Manga {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  author: string;
  artist: string;
  status: 'ongoing' | 'completed' | 'hiatus' | 'cancelled';
  year: number | null;
  contentRating: string;
  tags: string[];
  type: 'Manga' | 'Manhwa' | 'Manhua';
  lastUpdated: string;
  followerCount: number;
}

interface Chapter {
  id: string;
  chapterNumber: string;
  title: string;
  scanlationGroup: string;
  pageCount: number;
  publishAt: string;
  mangaId: string;
  mangaTitle: string;
}

interface BookmarkEntry {
  mangaId: string;
  title: string;
  coverUrl: string;
  author: string;
  status: string;
  type: string;
  savedAt: number;
}

interface HistoryEntry {
  mangaId: string;
  chapterId: string;
  pageNumber: number;
  chapterNumber: string;
  timestamp: number;
  title: string;
  coverUrl: string;
  totalPages: number;
}

interface ReaderPreferences {
  mode: 'vertical' | 'paged';
  quality: 'high' | 'datasaver';
  background: 'dark' | 'light';
  fit: 'width' | 'height' | 'original';
}

type Theme = 'dark' | 'light' | 'system';
type Page = 'home' | 'search' | 'manga' | 'reader' | 'bookmarks' | 'history' | 'genre';

interface AppContextType {
  theme: Theme;
  setTheme: (t: Theme) => void;
  navigate: (page: Page, params?: Record<string, string>) => void;
  currentPage: Page;
  params: Record<string, string>;
  toast: (message: string, type?: 'success' | 'error') => void;
}

// ==================== CONTEXT ====================
const AppContext = createContext<AppContextType | null>(null);

const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
};

// ==================== STORAGE UTILS ====================
const storage = {
  get: <T,>(key: string, fallback: T): T => {
    try {
      const val = localStorage.getItem(key);
      return val ? JSON.parse(val) : fallback;
    } catch {
      return fallback;
    }
  },
  set: <T,>(key: string, value: T) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }
};

const getBookmarks = (): Record<string, BookmarkEntry> => 
  storage.get('mangasage-bookmarks', {});

const toggleBookmark = (manga: Partial<BookmarkEntry>): boolean => {
  const bookmarks = getBookmarks();
  if (bookmarks[manga.mangaId!]) {
    delete bookmarks[manga.mangaId!];
    storage.set('mangasage-bookmarks', bookmarks);
    return false;
  } else {
    bookmarks[manga.mangaId!] = {
      mangaId: manga.mangaId!,
      title: manga.title!,
      coverUrl: manga.coverUrl!,
      author: manga.author || 'Unknown',
      status: manga.status || 'ongoing',
      type: manga.type || 'Manga',
      savedAt: Date.now()
    };
    storage.set('mangasage-bookmarks', bookmarks);
    return true;
  }
};

const isBookmarked = (mangaId: string): boolean => !!getBookmarks()[mangaId];

const getHistory = (): Record<string, HistoryEntry> => 
  storage.get('mangasage-history', {});

const saveHistory = (entry: HistoryEntry) => {
  const history = getHistory();
  history[entry.mangaId] = entry;
  storage.set('mangasage-history', history);
};

// ==================== API UTILS ====================
const API_BASE = 'https://api.mangadex.org';

const formatManga = (data: any): Manga => {
  const attrs = data.attributes;
  const coverRel = data.relationships?.find((r: any) => r.type === 'cover_art');
  const authorRel = data.relationships?.find((r: any) => r.type === 'author');
  const coverFile = coverRel?.attributes?.fileName || '';
  
  const title = attrs.title?.en || attrs.title?.['ja-ro'] || Object.values(attrs.title || {})[0] || 'Unknown Title';
  const description = attrs.description?.en || attrs.description?.['ja-ro'] || Object.values(attrs.description || {})[0] || 'No description available.';
  
  const origLang = attrs.originalLanguage;
  let type: Manga['type'] = 'Manga';
  if (origLang === 'ko') type = 'Manhwa';
  else if (origLang === 'zh' || origLang === 'zh-hk') type = 'Manhua';
  
  const tags = (attrs.tags || [])
    .filter((t: any) => t.attributes?.group === 'genre')
    .map((t: any) => t.attributes?.name?.en || '')
    .filter(Boolean);
  
  return {
    id: data.id,
    title,
    description: description.slice(0, 500),
    coverUrl: coverFile ? `https://uploads.mangadex.org/covers/${data.id}/${coverFile}.256.jpg` : '/placeholder.png',
    author: authorRel?.attributes?.name || 'Unknown',
    artist: authorRel?.attributes?.name || 'Unknown',
    status: attrs.status || 'ongoing',
    year: attrs.year,
    contentRating: attrs.contentRating || 'safe',
    tags,
    type,
    lastUpdated: attrs.updatedAt || attrs.createdAt,
    followerCount: attrs.followedCount || 0
  };
};

const fetchAPI = async (endpoint: string, params: Record<string, string | string[]> = {}) => {
  const url = new URL(`${API_BASE}${endpoint}`);
  Object.entries(params).forEach(([k, v]) => {
    if (Array.isArray(v)) {
      v.forEach(item => url.searchParams.append(k, item));
    } else {
      url.searchParams.set(k, v);
    }
  });
  const res = await fetch(url.toString());
  return res.json();
};

const searchManga = async (query: string, offset = 0): Promise<{ manga: Manga[]; total: number }> => {
  const data = await fetchAPI('/manga', {
    title: query,
    limit: '24',
    offset: String(offset),
    'includes[]': ['cover_art', 'author'],
    'contentRating[]': ['safe', 'suggestive'],
    'order[relevance]': 'desc'
  });
  return {
    manga: (data.data || []).map(formatManga),
    total: data.total || 0
  };
};

const getPopularManga = async (): Promise<Manga[]> => {
  const data = await fetchAPI('/manga', {
    limit: '18',
    offset: '0',
    'includes[]': ['cover_art', 'author'],
    'contentRating[]': ['safe', 'suggestive'],
    'order[followedCount]': 'desc'
  });
  return (data.data || []).map(formatManga);
};

const getLatestUpdates = async (): Promise<Manga[]> => {
  const chapData = await fetchAPI('/chapter', {
    limit: '24',
    offset: '0',
    'translatedLanguage[]': ['en'],
    'order[publishAt]': 'desc',
    'includes[]': ['manga']
  });
  
  const mangaIds = [...new Set(
    (chapData.data || [])
      .map((c: any) => c.relationships?.find((r: any) => r.type === 'manga')?.id)
      .filter(Boolean)
  )].slice(0, 18) as string[];
  
  if (mangaIds.length === 0) return [];
  
  const mangaData = await fetchAPI('/manga', {
    'ids[]': mangaIds,
    limit: String(mangaIds.length),
    'includes[]': ['cover_art', 'author'],
    'contentRating[]': ['safe', 'suggestive']
  });
  
  return (mangaData.data || []).map(formatManga);
};

const getMangaDetails = async (id: string): Promise<Manga | null> => {
  try {
    const data = await fetchAPI(`/manga/${id}`, {
      'includes[]': ['cover_art', 'author']
    });
    return data.data ? formatManga(data.data) : null;
  } catch {
    return null;
  }
};

const getMangaChapters = async (mangaId: string): Promise<Chapter[]> => {
  const allChapters: Chapter[] = [];
  let offset = 0;
  let hasMore = true;
  
  while (hasMore && offset < 500) {
    const data = await fetchAPI(`/manga/${mangaId}/feed`, {
      limit: '500',
      offset: String(offset),
      'translatedLanguage[]': ['en'],
      'order[chapter]': 'asc'
    });
    
    const chapters = (data.data || []).map((c: any) => {
      const groupRel = c.relationships?.find((r: any) => r.type === 'scanlation_group');
      return {
        id: c.id,
        chapterNumber: c.attributes?.chapter || '0',
        title: c.attributes?.title || '',
        scanlationGroup: groupRel?.attributes?.name || 'Unknown',
        pageCount: c.attributes?.pages || 0,
        publishAt: c.attributes?.publishAt || '',
        mangaId,
        mangaTitle: ''
      };
    });
    
    allChapters.push(...chapters);
    hasMore = data.total > offset + 500;
    offset += 500;
  }
  
  // Deduplicate by chapter number
  const seen = new Set<string>();
  return allChapters.filter(c => {
    if (seen.has(c.chapterNumber)) return false;
    seen.add(c.chapterNumber);
    return true;
  });
};

const getChapterPages = async (chapterId: string): Promise<{ pages: string[]; dataSaver: string[] }> => {
  const data = await fetchAPI(`/at-home/server/${chapterId}`);
  const baseUrl = data.baseUrl;
  const hash = data.chapter?.hash;
  const pages = data.chapter?.data || [];
  const dataSaver = data.chapter?.dataSaver || [];
  
  return {
    pages: pages.map((p: string) => `${baseUrl}/data/${hash}/${p}`),
    dataSaver: dataSaver.map((p: string) => `${baseUrl}/data-saver/${hash}/${p}`)
  };
};

const getChapterInfo = async (chapterId: string): Promise<Chapter | null> => {
  try {
    const data = await fetchAPI(`/chapter/${chapterId}`, {
      'includes[]': 'manga'
    });
    if (!data.data) return null;
    const c = data.data;
    const mangaRel = c.relationships?.find((r: any) => r.type === 'manga');
    return {
      id: c.id,
      chapterNumber: c.attributes?.chapter || '0',
      title: c.attributes?.title || '',
      scanlationGroup: '',
      pageCount: c.attributes?.pages || 0,
      publishAt: c.attributes?.publishAt || '',
      mangaId: mangaRel?.id || '',
      mangaTitle: mangaRel?.attributes?.title?.en || ''
    };
  } catch {
    return null;
  }
};

const getMangaByTag = async (tagId: string, offset = 0): Promise<{ manga: Manga[]; total: number }> => {
  const data = await fetchAPI('/manga', {
    'includedTags[]': [tagId],
    limit: '24',
    offset: String(offset),
    'includes[]': ['cover_art', 'author'],
    'contentRating[]': ['safe', 'suggestive'],
    'order[followedCount]': 'desc'
  });
  return {
    manga: (data.data || []).map(formatManga),
    total: data.total || 0
  };
};

const getTags = async (): Promise<{ id: string; name: string }[]> => {
  const data = await fetchAPI('/manga/tag');
  return (data.data || [])
    .filter((t: any) => t.attributes?.group === 'genre')
    .map((t: any) => ({
      id: t.id,
      name: t.attributes?.name?.en || ''
    }))
    .sort((a: any, b: any) => a.name.localeCompare(b.name));
};

// ==================== HOOKS ====================
function useLocalStorage<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => storage.get(key, initial));
  const setStoredValue = useCallback((v: T) => {
    setValue(v);
    storage.set(key, v);
  }, [key]);
  return [value, setStoredValue];
}

// ==================== COMPONENTS ====================

// ThemeToggle
function ThemeToggle() {
  const { theme, setTheme } = useApp();
  const icons = { dark: Moon, light: Sun, system: Monitor };
  const labels = { dark: 'Dark', light: 'Light', system: 'System' };
  const Icon = icons[theme];
  const nextTheme = theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark';
  
  return (
    <button
      onClick={() => setTheme(nextTheme)}
      className="p-2 rounded-lg hover:bg-white/10 transition-colors"
      aria-label={`Current theme: ${labels[theme]}. Click to switch.`}
      title={`Theme: ${labels[theme]}`}
    >
      <Icon className="w-5 h-5" />
    </button>
  );
}

// Logo
function Logo({ className = '' }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className="w-8 h-8 bg-gradient-to-br from-sage-400 to-sage-600 rounded-lg flex items-center justify-center">
        <BookOpen className="w-5 h-5 text-white" />
      </div>
      <span className="text-xl font-bold">
        Manga<span className="text-sage-400">Sage</span>
      </span>
    </div>
  );
}

// SearchBar
function SearchBar({ className = '' }: { className?: string }) {
  const { navigate } = useApp();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      navigate('search', { q: query.trim() });
    }
  };
  
  return (
    <form onSubmit={handleSubmit} className={`relative ${className}`}>
      <div className={`flex items-center bg-white/10 rounded-lg border border-white/10 overflow-hidden transition-all ${expanded ? 'w-full' : ''}`}>
        <Search className="w-5 h-5 ml-3 text-zinc-400 flex-shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search manga..."
          className="w-full px-3 py-2 bg-transparent outline-none text-sm min-w-0"
          onFocus={() => setExpanded(true)}
          onBlur={() => !query && setExpanded(false)}
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="p-2 hover:text-sage-400 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </form>
  );
}

// Navbar
function Navbar() {
  const { navigate, currentPage } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  
  const navLinks = [
    { icon: Home, label: 'Home', page: 'home' as Page },
    { icon: Bookmark, label: 'Bookmarks', page: 'bookmarks' as Page },
    { icon: History, label: 'History', page: 'history' as Page }
  ];
  
  return (
    <>
      <nav className="sticky top-0 z-50 glass border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex items-center justify-between h-16">
            <button onClick={() => navigate('home')} className="flex-shrink-0">
              <Logo />
            </button>
            
            <div className="hidden md:flex items-center flex-1 max-w-xl mx-8">
              <SearchBar className="w-full" />
            </div>
            
            <div className="hidden md:flex items-center gap-1">
              {navLinks.map(({ icon: Icon, label, page }) => (
                <button
                  key={page}
                  onClick={() => navigate(page)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-colors ${
                    currentPage === page ? 'bg-sage-400/20 text-sage-400' : 'hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-sm">{label}</span>
                </button>
              ))}
              <ThemeToggle />
            </div>
            
            <div className="flex md:hidden items-center gap-2">
              <button
                onClick={() => navigate('search', { q: '' })}
                className="p-2 rounded-lg hover:bg-white/10"
              >
                <Search className="w-5 h-5" />
              </button>
              <ThemeToggle />
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="p-2 rounded-lg hover:bg-white/10"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>
      </nav>
      
      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/80" onClick={() => setMobileMenuOpen(false)} />
          <div className="absolute top-16 right-0 w-64 bg-[#161618] border-l border-white/10 h-full">
            <div className="p-4">
              <SearchBar className="mb-4" />
              <div className="flex flex-col gap-2">
                {navLinks.map(({ icon: Icon, label, page }) => (
                  <button
                    key={page}
                    onClick={() => { navigate(page); setMobileMenuOpen(false); }}
                    className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                      currentPage === page ? 'bg-sage-400/20 text-sage-400' : 'hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      
      {/* Mobile Bottom Nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 md:hidden glass border-t border-white/10">
        <div className="flex items-center justify-around h-16">
          {navLinks.map(({ icon: Icon, label, page }) => (
            <button
              key={page}
              onClick={() => navigate(page)}
              className={`flex flex-col items-center gap-1 px-4 py-2 ${
                currentPage === page ? 'text-sage-400' : 'text-zinc-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-xs">{label}</span>
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}

// Footer
function Footer() {
  const { navigate } = useApp();
  
  return (
    <footer className="bg-[#161618] border-t border-white/10 mt-auto">
      <div className="max-w-7xl mx-auto px-4 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="col-span-1 md:col-span-2">
            <Logo className="mb-4" />
            <p className="text-zinc-400 text-sm max-w-md">
              Your Gateway to Infinite Manga. Read thousands of manga, manhwa, and manhua online for free.
            </p>
          </div>
          
          <div>
            <h4 className="font-semibold mb-4">Quick Links</h4>
            <div className="flex flex-col gap-2 text-sm text-zinc-400">
              <button onClick={() => navigate('home')} className="hover:text-sage-400 text-left">Home</button>
              <button onClick={() => navigate('home')} className="hover:text-sage-400 text-left">Popular</button>
              <button onClick={() => navigate('home')} className="hover:text-sage-400 text-left">Latest</button>
              <button onClick={() => navigate('home')} className="hover:text-sage-400 text-left">Genres</button>
            </div>
          </div>
          
          <div>
            <h4 className="font-semibold mb-4">Legal</h4>
            <div className="flex flex-col gap-2 text-sm text-zinc-400">
              <span className="cursor-default">Privacy Policy</span>
              <span className="cursor-default">Terms of Service</span>
            </div>
          </div>
        </div>
        
        <div className="mt-8 pt-8 border-t border-white/10">
          <p className="text-xs text-zinc-500 text-center">
            Disclaimer: MangaSage does not host any manga content. All images and data are sourced from MangaDex API. 
            © {new Date().getFullYear()} MangaSage. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}

// MangaCard
function MangaCard({ manga }: { manga: Manga }) {
  const { navigate } = useApp();
  const [imageLoaded, setImageLoaded] = useState(false);
  const [bookmarked, setBookmarked] = useState(isBookmarked(manga.id));
  
  const statusColors: Record<string, string> = {
    ongoing: 'bg-green-500',
    completed: 'bg-blue-500',
    hiatus: 'bg-yellow-500',
    cancelled: 'bg-red-500'
  };
  
  const handleBookmark = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newState = toggleBookmark({
      mangaId: manga.id,
      title: manga.title,
      coverUrl: manga.coverUrl,
      author: manga.author,
      status: manga.status,
      type: manga.type
    });
    setBookmarked(newState);
  };
  
  return (
    <div 
      className="group cursor-pointer"
      onClick={() => navigate('manga', { id: manga.id })}
    >
      <div className="relative aspect-[3/4] rounded-xl overflow-hidden bg-[#161618]">
        {!imageLoaded && <div className="absolute inset-0 skeleton" />}
        <img
          src={manga.coverUrl}
          alt={manga.title}
          loading="lazy"
          onLoad={() => setImageLoaded(true)}
          className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
        />
        
        {/* Badges */}
        <div className="absolute top-2 left-2 flex flex-col gap-1">
          <span className={`${statusColors[manga.status]} text-white text-xs px-2 py-0.5 rounded-full capitalize`}>
            {manga.status}
          </span>
        </div>
        <div className="absolute top-2 right-2">
          <span className="bg-[#0a0a0b]/80 text-sage-400 text-xs px-2 py-0.5 rounded-full">
            {manga.type}
          </span>
        </div>
        
        {/* Bookmark */}
        <button
          onClick={handleBookmark}
          className={`absolute bottom-2 right-2 p-2 rounded-full transition-all ${
            bookmarked 
              ? 'bg-sage-400 text-white' 
              : 'bg-black/50 text-white opacity-0 group-hover:opacity-100'
          }`}
        >
          <Heart className={`w-4 h-4 ${bookmarked ? 'fill-current' : ''}`} />
        </button>
        
        {/* Overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
      </div>
      
      <div className="mt-2">
        <h3 className="font-medium text-sm line-clamp-2 group-hover:text-sage-400 transition-colors">
          {manga.title}
        </h3>
        <p className="text-xs text-zinc-400 mt-1">{manga.author}</p>
      </div>
    </div>
  );
}

// MangaGrid
function MangaGrid({ manga, loading }: { manga: Manga[]; loading?: boolean }) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="animate-pulse">
            <div className="aspect-[3/4] rounded-xl skeleton" />
            <div className="mt-2 h-4 skeleton rounded" />
            <div className="mt-1 h-3 skeleton rounded w-2/3" />
          </div>
        ))}
      </div>
    );
  }
  
  if (manga.length === 0) {
    return (
      <div className="text-center py-16">
        <BookOpen className="w-16 h-16 mx-auto text-zinc-500 mb-4" />
        <h3 className="text-xl font-semibold mb-2">No manga found</h3>
        <p className="text-zinc-400">Try browsing our popular manga or searching for something else.</p>
      </div>
    );
  }
  
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
      {manga.map((m) => (
        <MangaCard key={m.id} manga={m} />
      ))}
    </div>
  );
}

// AdBanner Component
function AdBanner({ className = '' }: { className?: string }) {
  return (
    <div className={`bg-[#161618] border border-white/10 rounded-xl p-4 ${className}`}>
      <p className="text-xs text-zinc-500 text-center mb-2">Advertisement</p>
      <div className="h-24 skeleton rounded flex items-center justify-center">
        <span className="text-zinc-500 text-sm">Ad Space</span>
      </div>
    </div>
  );
}

// Pagination
function Pagination({ currentPage, totalPages, onPageChange }: { 
  currentPage: number; 
  totalPages: number; 
  onPageChange: (p: number) => void;
}) {
  const pages = useMemo(() => {
    const items: (number | 'ellipsis')[] = [];
    const show = 5;
    const half = Math.floor(show / 2);
    
    let start = Math.max(1, currentPage - half);
    let end = Math.min(totalPages, currentPage + half);
    
    if (currentPage <= half) end = Math.min(totalPages, show);
    if (currentPage > totalPages - half) start = Math.max(1, totalPages - show + 1);
    
    if (start > 1) {
      items.push(1);
      if (start > 2) items.push('ellipsis');
    }
    
    for (let i = start; i <= end; i++) items.push(i);
    
    if (end < totalPages) {
      if (end < totalPages - 1) items.push('ellipsis');
      items.push(totalPages);
    }
    
    return items;
  }, [currentPage, totalPages]);
  
  if (totalPages <= 1) return null;
  
  return (
    <div className="flex items-center justify-center gap-2 mt-8">
      <button
        onClick={() => onPageChange(currentPage - 1)}
        disabled={currentPage === 1}
        className="p-2 rounded-lg bg-[#161618] border border-white/10 disabled:opacity-50 hover:bg-white/10 transition-colors"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      
      {pages.map((p, i) => (
        p === 'ellipsis' ? (
          <span key={`e-${i}`} className="px-2 text-zinc-500">...</span>
        ) : (
          <button
            key={p}
            onClick={() => onPageChange(p as number)}
            className={`w-10 h-10 rounded-lg transition-colors ${
              currentPage === p 
                ? 'bg-sage-400 text-white' 
                : 'bg-[#161618] border border-white/10 hover:bg-white/10'
            }`}
          >
            {p}
          </button>
        )
      ))}
      
      <button
        onClick={() => onPageChange(currentPage + 1)}
        disabled={currentPage === totalPages}
        className="p-2 rounded-lg bg-[#161618] border border-white/10 disabled:opacity-50 hover:bg-white/10 transition-colors"
      >
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );
}

// GenrePills
function GenrePills({ tags, onClick }: { tags: string[]; onClick?: (tag: string) => void }) {
  const { navigate } = useApp();
  return (
    <div className="flex flex-wrap gap-2">
      {tags.map(tag => (
        <button
          key={tag}
          onClick={() => onClick ? onClick(tag) : navigate('genre', { tag: tag.toLowerCase() })}
          className="px-3 py-1 text-xs rounded-full bg-white/10 hover:bg-sage-400/20 hover:text-sage-400 transition-colors"
        >
          {tag}
        </button>
      ))}
    </div>
  );
}

// Toast
function Toast({ message, type, onClose }: { message: string; type: 'success' | 'error'; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 3000);
    return () => clearTimeout(timer);
  }, [onClose]);
  
  return (
    <div className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-lg shadow-lg animate-slide-in ${
      type === 'success' ? 'bg-sage-600' : 'bg-red-600'
    }`}>
      <p className="text-white text-sm font-medium">{message}</p>
    </div>
  );
}

// ScrollToTop
function ScrollToTop() {
  const [show, setShow] = useState(false);
  
  useEffect(() => {
    const handleScroll = () => setShow(window.scrollY > 500);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);
  
  if (!show) return null;
  
  return (
    <button
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      className="fixed bottom-20 md:bottom-8 right-4 z-40 p-3 rounded-full bg-sage-400 text-white shadow-lg hover:bg-sage-500 transition-colors"
    >
      <ChevronUp className="w-5 h-5" />
    </button>
  );
}

// ==================== PAGES ====================

// HomePage
function HomePage() {
  const { navigate } = useApp();
  const [popular, setPopular] = useState<Manga[]>([]);
  const [latest, setLatest] = useState<Manga[]>([]);
  const [loading, setLoading] = useState(true);
  const [genres, setGenres] = useState<{ id: string; name: string }[]>([]);
  
  useEffect(() => {
    Promise.all([
      getPopularManga(),
      getLatestUpdates(),
      getTags()
    ]).then(([p, l, g]) => {
      setPopular(p);
      setLatest(l);
      setGenres(g);
      setLoading(false);
    });
  }, []);
  
  const quickGenres = ['Action', 'Romance', 'Fantasy', 'Comedy', 'Drama', 'Horror', 'Sci-Fi', 'Slice of Life'];
  
  return (
    <div>
      {/* Hero */}
      <section className="relative bg-gradient-to-br from-sage-900/50 via-[#0a0a0b] to-[#0a0a0b] py-16 md:py-24">
        <div className="max-w-7xl mx-auto px-4 text-center">
          <h1 className="text-4xl md:text-6xl font-bold mb-4">
            Your Gateway to <span className="text-sage-400">Infinite Manga</span>
          </h1>
          <p className="text-lg text-zinc-400 mb-8 max-w-2xl mx-auto">
            Read thousands of manga, manhwa, and manhua online for free. Updated daily with the latest chapters.
          </p>
          
          <div className="max-w-xl mx-auto mb-8">
            <SearchBar className="w-full" />
          </div>
          
          <div className="flex flex-wrap justify-center gap-2">
            {quickGenres.map(genre => (
              <button
                key={genre}
                onClick={() => navigate('genre', { tag: genre.toLowerCase() })}
                className="px-4 py-2 rounded-full bg-white/10 hover:bg-sage-400/20 hover:text-sage-400 transition-colors text-sm"
              >
                {genre}
              </button>
            ))}
          </div>
        </div>
      </section>
      
      {/* Popular Manga */}
      <section className="max-w-7xl mx-auto px-4 py-12">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Star className="w-6 h-6 text-sage-400" />
            Popular Manga
          </h2>
        </div>
        <MangaGrid manga={popular} loading={loading} />
      </section>
      
      {/* Ad Banner */}
      <div className="max-w-7xl mx-auto px-4 py-8">
        <AdBanner />
      </div>
      
      {/* Latest Updates */}
      <section className="max-w-7xl mx-auto px-4 py-12">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Clock className="w-6 h-6 text-sage-400" />
            Latest Updates
          </h2>
        </div>
        <MangaGrid manga={latest} loading={loading} />
      </section>
      
      {/* Browse by Genre */}
      <section className="max-w-7xl mx-auto px-4 py-12">
        <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
          <Grid className="w-6 h-6 text-sage-400" />
          Browse by Genre
        </h2>
        <div className="flex flex-wrap gap-3">
          {genres.length > 0 ? genres.map(g => (
            <button
              key={g.id}
              onClick={() => navigate('genre', { tag: g.name.toLowerCase() })}
              className="px-4 py-2 rounded-lg bg-[#161618] border border-white/10 hover:border-sage-400 hover:text-sage-400 transition-colors"
            >
              {g.name}
            </button>
          )) : quickGenres.map(g => (
            <button
              key={g}
              onClick={() => navigate('genre', { tag: g.toLowerCase() })}
              className="px-4 py-2 rounded-lg bg-[#161618] border border-white/10 hover:border-sage-400 hover:text-sage-400 transition-colors"
            >
              {g}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

// SearchPage
function SearchPage({ query }: { query: string }) {
  const [results, setResults] = useState<Manga[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  
  useEffect(() => {
    if (!query) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    searchManga(query, (page - 1) * 24).then(data => {
      setResults(data.manga);
      setTotal(data.total);
      setLoading(false);
    });
  }, [query, page]);
  
  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold mb-2">
        {query ? `Search results for "${query}"` : 'Search'}
      </h1>
      {query && <p className="text-zinc-400 mb-6">{total} results found</p>}
      
      {!query ? (
        <div className="text-center py-16">
          <Search className="w-16 h-16 mx-auto text-zinc-500 mb-4" />
          <h3 className="text-xl font-semibold mb-2">Start searching</h3>
          <p className="text-zinc-400">Enter a manga title to find what you're looking for.</p>
        </div>
      ) : (
        <>
          <MangaGrid manga={results} loading={loading} />
          {total > 24 && (
            <Pagination
              currentPage={page}
              totalPages={Math.ceil(total / 24)}
              onPageChange={setPage}
            />
          )}
        </>
      )}
    </div>
  );
}

// GenrePage
function GenrePage({ tag }: { tag: string }) {
  const { navigate } = useApp();
  const [results, setResults] = useState<Manga[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [genres, setGenres] = useState<{ id: string; name: string }[]>([]);
  
  useEffect(() => {
    getTags().then(setGenres);
  }, []);
  
  useEffect(() => {
    setLoading(true);
    getTags().then(allTags => {
      const tagId = allTags.find(t => t.name.toLowerCase() === tag.toLowerCase())?.id;
      if (tagId) {
        return getMangaByTag(tagId, (page - 1) * 24);
      }
      return { manga: [], total: 0 };
    }).then(data => {
      setResults(data.manga);
      setTotal(data.total);
      setLoading(false);
    });
  }, [tag, page]);
  
  const capitalizedTag = tag.charAt(0).toUpperCase() + tag.slice(1);
  
  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">{capitalizedTag} Manga</h1>
        <p className="text-zinc-400">
          Browse the best {capitalizedTag.toLowerCase()} manga. {total} titles available.
        </p>
      </div>
      
      {/* Genre Navigation */}
      <div className="flex flex-wrap gap-2 mb-8 overflow-x-auto pb-2">
        {genres.slice(0, 15).map(g => (
          <button
            key={g.id}
            onClick={() => { navigate('genre', { tag: g.name.toLowerCase() }); setPage(1); }}
            className={`px-4 py-2 rounded-full whitespace-nowrap transition-colors ${
              g.name.toLowerCase() === tag.toLowerCase()
                ? 'bg-sage-400 text-white'
                : 'bg-white/10 hover:bg-sage-400/20'
            }`}
          >
            {g.name}
          </button>
        ))}
      </div>
      
      <MangaGrid manga={results} loading={loading} />
      
      {total > 24 && (
        <Pagination
          currentPage={page}
          totalPages={Math.ceil(total / 24)}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}

// MangaDetailPage
function MangaDetailPage({ mangaId }: { mangaId: string }) {
  const { navigate } = useApp();
  const [manga, setManga] = useState<Manga | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loading, setLoading] = useState(true);
  const [chapterSort, setChapterSort] = useState<'asc' | 'desc'>('asc');
  const [chapterFilter, setChapterFilter] = useState('');
  const [chapterPage, setChapterPage] = useState(1);
  const [bookmarked, setBookmarked] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  
  useEffect(() => {
    setLoading(true);
    Promise.all([
      getMangaDetails(mangaId),
      getMangaChapters(mangaId)
    ]).then(([m, c]) => {
      setManga(m);
      setChapters(c);
      setBookmarked(isBookmarked(mangaId));
      setLoading(false);
    });
  }, [mangaId]);
  
  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="flex flex-col md:flex-row gap-8">
          <div className="w-full md:w-80 aspect-[3/4] skeleton rounded-xl" />
          <div className="flex-1">
            <div className="h-8 skeleton rounded w-3/4 mb-4" />
            <div className="h-4 skeleton rounded w-1/2 mb-2" />
            <div className="h-4 skeleton rounded w-1/3 mb-8" />
            <div className="h-32 skeleton rounded" />
          </div>
        </div>
      </div>
    );
  }
  
  if (!manga) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold mb-4">Manga not found</h1>
        <button onClick={() => navigate('home')} className="text-sage-400 hover:underline">
          Return to Home
        </button>
      </div>
    );
  }
  
  const history = getHistory()[mangaId];
  const sortedChapters = [...chapters].sort((a, b) => {
    const aNum = parseFloat(a.chapterNumber) || 0;
    const bNum = parseFloat(b.chapterNumber) || 0;
    return chapterSort === 'asc' ? aNum - bNum : bNum - aNum;
  });
  
  const filteredChapters = chapterFilter
    ? sortedChapters.filter(c => c.chapterNumber.includes(chapterFilter))
    : sortedChapters;
  
  const paginatedChapters = filteredChapters.slice((chapterPage - 1) * 100, chapterPage * 100);
  
  const handleBookmark = () => {
    const newState = toggleBookmark({
      mangaId: manga.id,
      title: manga.title,
      coverUrl: manga.coverUrl,
      author: manga.author,
      status: manga.status,
      type: manga.type
    });
    setBookmarked(newState);
  };
  
  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      {/* Breadcrumb */}
      <nav className="text-sm text-zinc-400 mb-6">
        <button onClick={() => navigate('home')} className="hover:text-sage-400">Home</button>
        <span className="mx-2">/</span>
        <span className="text-white">{manga.title}</span>
      </nav>
      
      <div className="flex flex-col lg:flex-row gap-8">
        {/* Left - Cover */}
        <div className="w-full lg:w-80 flex-shrink-0">
          <div className="aspect-[3/4] rounded-xl overflow-hidden bg-[#161618]">
            <img
              src={manga.coverUrl.replace('256', '512')}
              alt={manga.title}
              className="w-full h-full object-cover"
            />
          </div>
        </div>
        
        {/* Right - Info */}
        <div className="flex-1">
          <div className="flex items-start gap-4 mb-4">
            <h1 className="text-3xl font-bold flex-1">{manga.title}</h1>
            <button
              onClick={handleBookmark}
              className={`p-3 rounded-xl transition-all ${
                bookmarked 
                  ? 'bg-sage-400 text-white' 
                  : 'bg-white/10 hover:bg-sage-400/20'
              }`}
            >
              <Heart className={`w-6 h-6 ${bookmarked ? 'fill-current' : ''}`} />
            </button>
          </div>
          
          <div className="flex flex-wrap items-center gap-4 mb-4 text-sm">
            <span className="text-zinc-400">By <span className="text-white">{manga.author}</span></span>
            {manga.year && <span className="text-zinc-400">{manga.year}</span>}
            <span className={`px-3 py-1 rounded-full text-xs capitalize ${
              manga.status === 'ongoing' ? 'bg-green-500/20 text-green-400' :
              manga.status === 'completed' ? 'bg-blue-500/20 text-blue-400' :
              manga.status === 'hiatus' ? 'bg-yellow-500/20 text-yellow-400' :
              'bg-red-500/20 text-red-400'
            }`}>
              {manga.status}
            </span>
            <span className="px-3 py-1 rounded-full bg-white/10 text-xs">{manga.type}</span>
          </div>
          
          <div className={`text-zinc-300 mb-6 ${descExpanded ? '' : 'line-clamp-4'}`}>
            {manga.description}
          </div>
          {manga.description.length > 200 && (
            <button
              onClick={() => setDescExpanded(!descExpanded)}
              className="text-sage-400 text-sm mb-6 hover:underline"
            >
              {descExpanded ? 'Show less' : 'Read more'}
            </button>
          )}
          
          <div className="mb-8">
            <h3 className="text-sm font-semibold text-zinc-400 mb-2">Genres</h3>
            <GenrePills tags={manga.tags} />
          </div>
          
          {history && (
            <button
              onClick={() => navigate('reader', { chapterId: history.chapterId, mangaId })}
              className="flex items-center gap-2 px-6 py-3 bg-sage-400 text-white rounded-xl hover:bg-sage-500 transition-colors mb-6"
            >
              <BookOpen className="w-5 h-5" />
              Continue Reading — Chapter {history.chapterNumber} (Page {history.pageNumber}/{history.totalPages})
            </button>
          )}
        </div>
      </div>
      
      {/* Ad Banner */}
      <div className="my-8">
        <AdBanner />
      </div>
      
      {/* Chapter List */}
      <div className="bg-[#161618] rounded-xl border border-white/10 p-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <h2 className="text-xl font-bold">Chapters ({chapters.length})</h2>
          
          <div className="flex items-center gap-4">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                placeholder="Chapter #"
                value={chapterFilter}
                onChange={e => { setChapterFilter(e.target.value); setChapterPage(1); }}
                className="w-32 pl-9 pr-3 py-2 bg-white/10 rounded-lg text-sm outline-none focus:ring-2 focus:ring-sage-400"
              />
            </div>
            <button
              onClick={() => setChapterSort(s => s === 'asc' ? 'desc' : 'asc')}
              className="flex items-center gap-2 px-3 py-2 bg-white/10 rounded-lg hover:bg-white/20 transition-colors"
            >
              {chapterSort === 'asc' ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              <span className="text-sm">{chapterSort === 'asc' ? 'First' : 'Last'}</span>
            </button>
          </div>
        </div>
        
        <div className="divide-y divide-white/10 max-h-[600px] overflow-y-auto">
          {paginatedChapters.map(ch => (
            <button
              key={ch.id}
              onClick={() => navigate('reader', { chapterId: ch.id, mangaId })}
              className="w-full flex items-center justify-between py-3 px-2 hover:bg-white/5 transition-colors text-left rounded-lg"
            >
              <div>
                <span className="font-medium">Chapter {ch.chapterNumber}</span>
                {ch.title && <span className="text-zinc-400 ml-2">— {ch.title}</span>}
              </div>
              <div className="flex items-center gap-4 text-sm text-zinc-400">
                <span className="hidden sm:inline">{ch.scanlationGroup}</span>
                <span>{ch.pageCount} pages</span>
              </div>
            </button>
          ))}
        </div>
        
        {filteredChapters.length === 0 && (
          <p className="text-center py-8 text-zinc-400">No chapters found.</p>
        )}
        
        {filteredChapters.length > 100 && (
          <Pagination
            currentPage={chapterPage}
            totalPages={Math.ceil(filteredChapters.length / 100)}
            onPageChange={setChapterPage}
          />
        )}
      </div>
    </div>
  );
}

// ReaderPage
function ReaderPage({ chapterId, mangaId }: { chapterId: string; mangaId: string }) {
  const { navigate } = useApp();
  const [pages, setPages] = useState<string[]>([]);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [prefs, setPrefs] = useLocalStorage<ReaderPreferences>('mangasage-reader-prefs', {
    mode: 'vertical',
    quality: 'high',
    background: 'dark',
    fit: 'width'
  });
  const [showSettings, setShowSettings] = useState(false);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  
  useEffect(() => {
    setLoading(true);
    setCurrentPage(1);
    Promise.all([
      getChapterPages(chapterId),
      getChapterInfo(chapterId),
      getMangaChapters(mangaId)
    ]).then(([p, c, ch]) => {
      setPages(prefs.quality === 'high' ? p.pages : p.dataSaver);
      setChapter(c);
      setChapters(ch);
      setLoading(false);
      
      // Save to history
      if (c) {
        saveHistory({
          mangaId,
          chapterId,
          pageNumber: 1,
          chapterNumber: c.chapterNumber,
          timestamp: Date.now(),
          title: c.mangaTitle || '',
          coverUrl: '',
          totalPages: p.pages.length
        });
      }
    });
  }, [chapterId, mangaId, prefs.quality]);
  
  // Auto-hide toolbar
  useEffect(() => {
    let timer: NodeJS.Timeout;
    const show = () => {
      setToolbarVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setToolbarVisible(false), 3000);
    };
    window.addEventListener('mousemove', show);
    window.addEventListener('touchstart', show);
    show();
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousemove', show);
      window.removeEventListener('touchstart', show);
    };
  }, []);
  
  // Scroll tracking for vertical mode
  useEffect(() => {
    if (prefs.mode !== 'vertical') return;
    const handleScroll = () => {
      const scrollPos = window.scrollY + window.innerHeight / 2;
      const pageElements = document.querySelectorAll('[data-page]');
      let newPage = 1;
      pageElements.forEach((el, i) => {
        if (el.getBoundingClientRect().top + window.scrollY < scrollPos) {
          newPage = i + 1;
        }
      });
      if (newPage !== currentPage) {
        setCurrentPage(newPage);
        saveHistory({
          mangaId,
          chapterId,
          pageNumber: newPage,
          chapterNumber: chapter?.chapterNumber || '0',
          timestamp: Date.now(),
          title: chapter?.mangaTitle || '',
          coverUrl: '',
          totalPages: pages.length
        });
      }
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [prefs.mode, currentPage, chapter, pages.length, chapterId, mangaId]);
  
  // Keyboard shortcuts
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (prefs.mode === 'paged') {
        if (e.key === 'ArrowLeft' && currentPage > 1) setCurrentPage(p => p - 1);
        if (e.key === 'ArrowRight' && currentPage < pages.length) setCurrentPage(p => p + 1);
      }
      if (e.key === 'Escape') navigate('manga', { id: mangaId });
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [prefs.mode, currentPage, pages.length, navigate, mangaId]);
  
  const currentIndex = chapters.findIndex(c => c.id === chapterId);
  const prevChapter = currentIndex > 0 ? chapters[currentIndex - 1] : null;
  const nextChapter = currentIndex < chapters.length - 1 ? chapters[currentIndex + 1] : null;
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-12 h-12 animate-spin text-sage-400" />
      </div>
    );
  }
  
  const progress = pages.length > 0 ? (currentPage / pages.length) * 100 : 0;
  
  return (
    <div className={`min-h-screen ${prefs.background === 'light' ? 'bg-white' : 'bg-[#0a0a0b]'}`}>
      {/* Progress Bar */}
      <div className="fixed top-0 left-0 right-0 z-50 h-1 bg-black/50">
        <div 
          className="h-full bg-sage-400 transition-all duration-200"
          style={{ width: `${progress}%` }}
        />
      </div>
      
      {/* Toolbar */}
      <div className={`fixed top-1 left-0 right-0 z-40 transition-transform duration-300 ${toolbarVisible ? 'translate-y-0' : '-translate-y-full'}`}>
        <div className="max-w-4xl mx-auto px-4 py-2 flex items-center justify-between glass rounded-b-xl">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('manga', { id: mangaId })}
              className="p-2 hover:bg-white/10 rounded-lg transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="hidden sm:block">
              <p className="text-sm font-medium truncate max-w-[200px]">{chapter?.mangaTitle}</p>
              <p className="text-xs text-zinc-400">Chapter {chapter?.chapterNumber}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <span className="text-sm text-zinc-400">
              {currentPage} / {pages.length}
            </span>
            <button
              onClick={() => setShowSettings(!showSettings)}
              className="p-2 hover:bg-white/10 rounded-lg transition-colors"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
        
        {/* Settings Panel */}
        {showSettings && (
          <div className="max-w-4xl mx-auto px-4 mt-2">
            <div className="glass rounded-xl p-4 grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm text-zinc-400 mb-2 block">Reading Mode</label>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPrefs({ ...prefs, mode: 'vertical' })}
                    className={`flex-1 py-2 rounded-lg text-sm ${prefs.mode === 'vertical' ? 'bg-sage-400 text-white' : 'bg-white/10'}`}
                  >
                    Vertical
                  </button>
                  <button
                    onClick={() => setPrefs({ ...prefs, mode: 'paged' })}
                    className={`flex-1 py-2 rounded-lg text-sm ${prefs.mode === 'paged' ? 'bg-sage-400 text-white' : 'bg-white/10'}`}
                  >
                    Paged
                  </button>
                </div>
              </div>
              <div>
                <label className="text-sm text-zinc-400 mb-2 block">Quality</label>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPrefs({ ...prefs, quality: 'high' })}
                    className={`flex-1 py-2 rounded-lg text-sm ${prefs.quality === 'high' ? 'bg-sage-400 text-white' : 'bg-white/10'}`}
                  >
                    High
                  </button>
                  <button
                    onClick={() => setPrefs({ ...prefs, quality: 'datasaver' })}
                    className={`flex-1 py-2 rounded-lg text-sm ${prefs.quality === 'datasaver' ? 'bg-sage-400 text-white' : 'bg-white/10'}`}
                  >
                    Data Saver
                  </button>
                </div>
              </div>
              <div>
                <label className="text-sm text-zinc-400 mb-2 block">Background</label>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPrefs({ ...prefs, background: 'dark' })}
                    className={`flex-1 py-2 rounded-lg text-sm ${prefs.background === 'dark' ? 'bg-sage-400 text-white' : 'bg-white/10'}`}
                  >
                    Dark
                  </button>
                  <button
                    onClick={() => setPrefs({ ...prefs, background: 'light' })}
                    className={`flex-1 py-2 rounded-lg text-sm ${prefs.background === 'light' ? 'bg-sage-400 text-white' : 'bg-white/10'}`}
                  >
                    Light
                  </button>
                </div>
              </div>
              <div>
                <label className="text-sm text-zinc-400 mb-2 block">Fit</label>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPrefs({ ...prefs, fit: 'width' })}
                    className={`flex-1 py-2 rounded-lg text-sm ${prefs.fit === 'width' ? 'bg-sage-400 text-white' : 'bg-white/10'}`}
                  >
                    Width
                  </button>
                  <button
                    onClick={() => setPrefs({ ...prefs, fit: 'original' })}
                    className={`flex-1 py-2 rounded-lg text-sm ${prefs.fit === 'original' ? 'bg-sage-400 text-white' : 'bg-white/10'}`}
                  >
                    Original
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      
      {/* Chapter Content */}
      <div className="pt-20 pb-24">
        {prefs.mode === 'vertical' ? (
          <div className="max-w-[900px] mx-auto">
            {pages.map((page, i) => (
              <div key={i} data-page={i + 1} className="mb-1">
                <img
                  src={page}
                  alt={`Page ${i + 1}`}
                  loading="lazy"
                  className={`mx-auto ${prefs.fit === 'width' ? 'w-full' : ''}`}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="max-w-[900px] mx-auto px-4">
            <img
              src={pages[currentPage - 1]}
              alt={`Page ${currentPage}`}
              className={`mx-auto ${prefs.fit === 'width' ? 'w-full' : ''}`}
            />
            <div className="flex items-center justify-between mt-4">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-4 py-2 bg-white/10 rounded-lg disabled:opacity-50 hover:bg-white/20 transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span className="text-zinc-400">Page {currentPage} of {pages.length}</span>
              <button
                onClick={() => setCurrentPage(p => Math.min(pages.length, p + 1))}
                disabled={currentPage === pages.length}
                className="px-4 py-2 bg-white/10 rounded-lg disabled:opacity-50 hover:bg-white/20 transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}
        
        {/* End of Chapter */}
        {(prefs.mode === 'vertical' || currentPage === pages.length) && (
          <div className="max-w-[900px] mx-auto px-4 py-12 text-center">
            <AdBanner className="mb-8" />
            <h3 className="text-xl font-bold mb-4">End of Chapter {chapter?.chapterNumber}</h3>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              {prevChapter ? (
                <button
                  onClick={() => navigate('reader', { chapterId: prevChapter.id, mangaId })}
                  className="flex items-center gap-2 px-6 py-3 bg-white/10 rounded-xl hover:bg-white/20 transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                  Previous Chapter
                </button>
              ) : (
                <button
                  onClick={() => navigate('manga', { id: mangaId })}
                  className="flex items-center gap-2 px-6 py-3 bg-white/10 rounded-xl hover:bg-white/20 transition-colors"
                >
                  <ArrowLeft className="w-5 h-5" />
                  Back to Manga
                </button>
              )}
              {nextChapter ? (
                <button
                  onClick={() => navigate('reader', { chapterId: nextChapter.id, mangaId })}
                  className="flex items-center gap-2 px-6 py-3 bg-sage-400 text-white rounded-xl hover:bg-sage-500 transition-colors"
                >
                  Next Chapter
                  <ChevronRight className="w-5 h-5" />
                </button>
              ) : (
                <button
                  onClick={() => navigate('manga', { id: mangaId })}
                  className="flex items-center gap-2 px-6 py-3 bg-sage-400 text-white rounded-xl hover:bg-sage-500 transition-colors"
                >
                  Back to Manga
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// BookmarksPage
function BookmarksPage() {
  const { navigate } = useApp();
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>([]);
  
  useEffect(() => {
    const all = getBookmarks();
    setBookmarks(Object.values(all).sort((a, b) => b.savedAt - a.savedAt));
  }, []);
  
  const handleRemove = (mangaId: string) => {
    toggleBookmark({ mangaId });
    setBookmarks(prev => prev.filter(b => b.mangaId !== mangaId));
  };
  
  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold mb-6">Your Bookmarks</h1>
      
      <AdBanner className="mb-8" />
      
      {bookmarks.length === 0 ? (
        <div className="text-center py-16">
          <Bookmark className="w-16 h-16 mx-auto text-zinc-500 mb-4" />
          <h3 className="text-xl font-semibold mb-2">No bookmarks yet</h3>
          <p className="text-zinc-400 mb-6">Start bookmarking your favorite manga to read later.</p>
          <button
            onClick={() => navigate('home')}
            className="px-6 py-3 bg-sage-400 text-white rounded-xl hover:bg-sage-500 transition-colors"
          >
            Browse Popular Manga
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {bookmarks.map(b => (
            <div key={b.mangaId} className="group relative">
              <div 
                className="cursor-pointer"
                onClick={() => navigate('manga', { id: b.mangaId })}
              >
                <div className="relative aspect-[3/4] rounded-xl overflow-hidden bg-[#161618]">
                  <img
                    src={b.coverUrl}
                    alt={b.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <h3 className="mt-2 font-medium text-sm line-clamp-2 group-hover:text-sage-400 transition-colors">
                  {b.title}
                </h3>
                <p className="text-xs text-zinc-400">{b.author}</p>
              </div>
              <button
                onClick={() => handleRemove(b.mangaId)}
                className="absolute top-2 right-2 p-1.5 rounded-full bg-red-500 text-white opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// HistoryPage
function HistoryPage() {
  const { navigate } = useApp();
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  
  useEffect(() => {
    const all = getHistory();
    setHistory(Object.values(all).sort((a, b) => b.timestamp - a.timestamp));
  }, []);
  
  const handleRemove = (mangaId: string) => {
    const all = getHistory();
    delete all[mangaId];
    storage.set('mangasage-history', all);
    setHistory(prev => prev.filter(h => h.mangaId !== mangaId));
  };
  
  const handleClearAll = () => {
    storage.set('mangasage-history', {});
    setHistory([]);
  };
  
  const getRelativeTime = (timestamp: number) => {
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
    return `${days} day${days > 1 ? 's' : ''} ago`;
  };
  
  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Reading History</h1>
        {history.length > 0 && (
          <button
            onClick={handleClearAll}
            className="text-sm text-red-400 hover:text-red-300 transition-colors"
          >
            Clear All History
          </button>
        )}
      </div>
      
      <AdBanner className="mb-8" />
      
      {history.length === 0 ? (
        <div className="text-center py-16">
          <History className="w-16 h-16 mx-auto text-zinc-500 mb-4" />
          <h3 className="text-xl font-semibold mb-2">No reading history</h3>
          <p className="text-zinc-400 mb-6">Your reading history will appear here as you read manga.</p>
          <button
            onClick={() => navigate('home')}
            className="px-6 py-3 bg-sage-400 text-white rounded-xl hover:bg-sage-500 transition-colors"
          >
            Start Reading
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {history.map(h => (
            <div 
              key={h.mangaId}
              className="flex items-center gap-4 p-4 bg-[#161618] rounded-xl border border-white/10 group"
            >
              <div 
                className="w-16 h-24 rounded-lg overflow-hidden flex-shrink-0 cursor-pointer"
                onClick={() => navigate('manga', { id: h.mangaId })}
              >
                <img
                  src={h.coverUrl}
                  alt={h.title}
                  className="w-full h-full object-cover"
                />
              </div>
              
              <div className="flex-1 min-w-0">
                <h3 
                  className="font-medium truncate cursor-pointer hover:text-sage-400 transition-colors"
                  onClick={() => navigate('manga', { id: h.mangaId })}
                >
                  {h.title}
                </h3>
                <p className="text-sm text-zinc-400">
                  Chapter {h.chapterNumber} • Page {h.pageNumber}/{h.totalPages}
                </p>
                <p className="text-xs text-zinc-500 mt-1">{getRelativeTime(h.timestamp)}</p>
              </div>
              
              <div className="flex items-center gap-2">
                <button
                  onClick={() => navigate('reader', { chapterId: h.chapterId, mangaId: h.mangaId })}
                  className="px-4 py-2 bg-sage-400 text-white rounded-lg text-sm hover:bg-sage-500 transition-colors"
                >
                  Continue
                </button>
                <button
                  onClick={() => handleRemove(h.mangaId)}
                  className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-red-400 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ==================== APP ====================
export default function App() {
  const [theme, setThemeState] = useLocalStorage<Theme>('theme', 'dark');
  const [currentPage, setCurrentPage] = useState<Page>('home');
  const [params, setParams] = useState<Record<string, string>>({});
  const [toastMsg, setToastMsg] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  
  // Apply theme
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.classList.toggle('light', !prefersDark);
    } else {
      root.classList.toggle('light', theme === 'light');
    }
  }, [theme]);
  
  // Parse URL hash for routing
  useEffect(() => {
    const parseHash = () => {
      const hash = window.location.hash.slice(1) || '/';
      const [path, queryString] = hash.split('?');
      const searchParams = new URLSearchParams(queryString || '');
      
      if (path === '/' || path === '') {
        setCurrentPage('home');
        setParams({});
      } else if (path === '/search') {
        setCurrentPage('search');
        setParams({ q: searchParams.get('q') || '' });
      } else if (path.startsWith('/manga/')) {
        setCurrentPage('manga');
        setParams({ id: path.split('/')[2] });
      } else if (path.startsWith('/chapter/')) {
        setCurrentPage('reader');
        const mangaId = searchParams.get('mangaId') || '';
        setParams({ chapterId: path.split('/')[2], mangaId });
      } else if (path === '/bookmarks') {
        setCurrentPage('bookmarks');
        setParams({});
      } else if (path === '/history') {
        setCurrentPage('history');
        setParams({});
      } else if (path.startsWith('/genre/')) {
        setCurrentPage('genre');
        setParams({ tag: path.split('/')[2] });
      }
    };
    
    parseHash();
    window.addEventListener('hashchange', parseHash);
    return () => window.removeEventListener('hashchange', parseHash);
  }, []);
  
  const navigate = useCallback((page: Page, newParams: Record<string, string> = {}) => {
    window.scrollTo(0, 0);
    let hash = '/';
    
    switch (page) {
      case 'home':
        hash = '/';
        break;
      case 'search':
        hash = `/search?q=${encodeURIComponent(newParams.q || '')}`;
        break;
      case 'manga':
        hash = `/manga/${newParams.id}`;
        break;
      case 'reader':
        hash = `/chapter/${newParams.chapterId}?mangaId=${newParams.mangaId}`;
        break;
      case 'bookmarks':
        hash = '/bookmarks';
        break;
      case 'history':
        hash = '/history';
        break;
      case 'genre':
        hash = `/genre/${newParams.tag}`;
        break;
    }
    
    window.location.hash = hash;
  }, []);
  
  const toast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToastMsg({ message, type });
  }, []);
  
  const renderPage = () => {
    switch (currentPage) {
      case 'home':
        return <HomePage />;
      case 'search':
        return <SearchPage query={params.q || ''} />;
      case 'manga':
        return <MangaDetailPage mangaId={params.id} />;
      case 'reader':
        return <ReaderPage chapterId={params.chapterId} mangaId={params.mangaId} />;
      case 'bookmarks':
        return <BookmarksPage />;
      case 'history':
        return <HistoryPage />;
      case 'genre':
        return <GenrePage tag={params.tag} />;
      default:
        return <HomePage />;
    }
  };
  
  const showLayout = currentPage !== 'reader';
  
  return (
    <AppContext.Provider value={{ theme, setTheme: setThemeState, navigate, currentPage, params, toast }}>
      <div className={`min-h-screen flex flex-col ${currentPage === 'reader' ? '' : 'pb-16 md:pb-0'}`}>
        {showLayout && <Navbar />}
        <main className="flex-1">
          {renderPage()}
        </main>
        {showLayout && <Footer />}
        <ScrollToTop />
        {toastMsg && (
          <Toast
            message={toastMsg.message}
            type={toastMsg.type}
            onClose={() => setToastMsg(null)}
          />
        )}
      </div>
    </AppContext.Provider>
  );
}