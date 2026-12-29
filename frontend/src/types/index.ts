export interface UserProfile {
  id: string;
  name: string;
  tone: string;
  voiceGuidelines: string;
  bannedWords: string[];
  defaultCTAs: string[];
  logoUrl?: string;
}

export interface VideoStats {
  viewCount: string;
  likeCount: string;
  commentCount: string;
}

export interface Video {
  id: string;
  snippet: {
    title: string;
    description: string;
    tags?: string[];
    thumbnails: {
      medium: { url: string };
      high: { url: string };
      maxres?: { url: string };
    };
  };
  statistics: VideoStats;
}

// Structure for your AI Generator Output
export interface GeneratorResult {
  game: string;
  platformTitle: string;
  platformDescription: string;
  platformTags: string[];
  thumbnail: {
    description: string;
    layers: Array<{ layer: number; type: string; content: string }>;
  };
  preferences?: { platform: string; language: string; descriptionLength: string; originalQuery: string };
}

// A saved generation. createdAt is empty for a moment until the server has set it.
export interface HistoryItem extends GeneratorResult {
  id: string;
  createdAt?: { toDate: () => Date } | null;
}

export interface DailyIdea {
  game: string;
  title: string;
  idea: string;
  difficulty?: string;
}

export interface YouTubeAnalytics {
  channelTitle: string;
  thumbnail?: string;
  stats: {
    views: number;
    netSubs: number;
    watchTimeHours: number;
    likes: number;
    totalSubscribers: number;
    watchHours12Months: number;
  };
}

export interface TwitchAnalytics {
  channelTitle: string;
  thumbnail?: string;
  stats: { followers: number; isLive: boolean; currentViewers: number };
}
