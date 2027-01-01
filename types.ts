// What the API sends, shared by the server and the client
export interface Album {
  id: number;
  title: string;
  artist: string;
  year: number | null;
}

export interface Track {
  id: number;
  title: string;
  artist: string;
  duration: number | null;
}

export interface AlbumDetails extends Album {
  tracks: Track[];
}

export interface ArtistDetails {
  artist: string;
  albums: Album[];
}

// From TheAudioDB; null when it has nothing
export interface ArtistInfo {
  bio: string | null;
  genre: string | null;
  image: string | null;
  url: string | null;
}
