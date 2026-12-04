// Hand-written to match supabase/schema.sql.
// If you change the schema, either update this file or regenerate it with:
//   npx supabase gen types typescript --project-id <ref> --schema public > src/types/database.ts

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      collections: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          description: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          name: string;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      videos: {
        Row: {
          id: string;
          user_id: string;
          url: string;
          canonical_url: string;
          provider: string;
          provider_video_id: string | null;
          title: string | null;
          thumbnail_url: string | null;
          author_name: string | null;
          author_url: string | null;
          duration_seconds: number | null;
          embed_url: string | null;
          embed_html: string | null;
          embed_kind: "iframe" | "video" | "html" | null;
          embeddable: boolean;
          site_name: string | null;
          description: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          url: string;
          canonical_url: string;
          provider?: string;
          provider_video_id?: string | null;
          title?: string | null;
          thumbnail_url?: string | null;
          author_name?: string | null;
          author_url?: string | null;
          duration_seconds?: number | null;
          embed_url?: string | null;
          embed_html?: string | null;
          embed_kind?: "iframe" | "video" | "html" | null;
          embeddable?: boolean;
          site_name?: string | null;
          description?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          url?: string;
          canonical_url?: string;
          provider?: string;
          provider_video_id?: string | null;
          title?: string | null;
          thumbnail_url?: string | null;
          author_name?: string | null;
          author_url?: string | null;
          duration_seconds?: number | null;
          embed_url?: string | null;
          embed_html?: string | null;
          embed_kind?: "iframe" | "video" | "html" | null;
          embeddable?: boolean;
          site_name?: string | null;
          description?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      tags: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          name: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      video_tags: {
        Row: {
          video_id: string;
          tag_id: string;
          user_id: string;
        };
        Insert: {
          video_id: string;
          tag_id: string;
          user_id?: string;
        };
        Update: {
          video_id?: string;
          tag_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "video_tags_video_id_fkey";
            columns: ["video_id"];
            isOneToOne: false;
            referencedRelation: "videos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "video_tags_tag_id_fkey";
            columns: ["tag_id"];
            isOneToOne: false;
            referencedRelation: "tags";
            referencedColumns: ["id"];
          },
        ];
      };
      collection_videos: {
        Row: {
          collection_id: string;
          video_id: string;
          user_id: string;
          position: number;
          added_at: string;
        };
        Insert: {
          collection_id: string;
          video_id: string;
          user_id?: string;
          position?: number;
          added_at?: string;
        };
        Update: {
          collection_id?: string;
          video_id?: string;
          user_id?: string;
          position?: number;
          added_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "collection_videos_collection_id_fkey";
            columns: ["collection_id"];
            isOneToOne: false;
            referencedRelation: "collections";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "collection_videos_video_id_fkey";
            columns: ["video_id"];
            isOneToOne: false;
            referencedRelation: "videos";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      video_feed: {
        Row: Database["public"]["Tables"]["videos"]["Row"] & {
          collection_ids: string[];
          tag_ids: string[];
        };
        Relationships: [];
      };
    };
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
export type Inserts<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];

export type Collection = Tables<"collections">;
export type Video = Tables<"videos">;
export type Tag = Tables<"tags">;
export type FeedVideo = Database["public"]["Views"]["video_feed"]["Row"];
