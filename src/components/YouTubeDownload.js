import { useState } from 'react';
import './YouTubeDownload.css';

const API_KEY = process.env.REACT_APP_YOUTUBE_API_KEY || process.env.REACT_APP_GEMINI_API_KEY;

export default function YouTubeDownload({ user, onLogout }) {
  const [channelUrl, setChannelUrl] = useState('');
  const [maxVideos, setMaxVideos] = useState(10);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState('');
  const [downloadData, setDownloadData] = useState(null);

  const username = user?.username || user;
  const firstName = user?.firstName || '';
  const lastName = user?.lastName || '';
  const fullName = [firstName, lastName].filter(Boolean).join(' ') || username;

  const extractChannelHandle = (url) => {
    const patterns = [
      /youtube\.com\/@([^/?]+)/,
      /youtube\.com\/channel\/([^/?]+)/,
      /youtube\.com\/c\/([^/?]+)/,
      /youtube\.com\/user\/([^/?]+)/,
    ];
    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) return match[1];
    }
    return url.replace(/^@/, '');
  };

  const searchChannelId = async (handle) => {
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&q=${encodeURIComponent(handle)}&key=${API_KEY}`;
    const res = await fetch(searchUrl);
    const data = await res.json();
    
    if (data.error) {
      if (data.error.message?.includes('API key not valid') || data.error.code === 400) {
        throw new Error('YouTube Data API is not enabled for this API key. Please enable it at console.cloud.google.com or add REACT_APP_YOUTUBE_API_KEY to .env');
      }
      if (data.error.message?.includes('accessNotConfigured') || data.error.code === 403) {
        throw new Error('YouTube Data API v3 is not enabled. Enable it at: https://console.cloud.google.com/apis/library/youtube.googleapis.com');
      }
      throw new Error(data.error.message || 'API error');
    }
    
    if (data.items && data.items.length > 0) {
      return data.items[0].snippet.channelId;
    }
    
    const channelApiUrl = `https://www.googleapis.com/youtube/v3/channels?part=id&forHandle=${encodeURIComponent(handle)}&key=${API_KEY}`;
    const channelRes = await fetch(channelApiUrl);
    const channelData = await channelRes.json();
    
    if (channelData.error) {
      throw new Error(channelData.error.message || 'Failed to find channel');
    }
    
    if (channelData.items && channelData.items.length > 0) {
      return channelData.items[0].id;
    }
    throw new Error('Channel not found. Please check the URL and try again.');
  };

  const getChannelVideos = async (channelId, maxResults) => {
    const videos = [];
    let pageToken = '';
    
    while (videos.length < maxResults) {
      const remaining = maxResults - videos.length;
      const pageSize = Math.min(remaining, 50);
      
      const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=${channelId}&type=video&order=date&maxResults=${pageSize}&key=${API_KEY}${pageToken ? `&pageToken=${pageToken}` : ''}`;
      const res = await fetch(searchUrl);
      const data = await res.json();
      
      if (data.error) {
        throw new Error(data.error.message || 'Failed to fetch videos');
      }
      
      if (!data.items || data.items.length === 0) break;
      
      const videoIds = data.items.map(item => item.id.videoId).join(',');
      const statsUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=${videoIds}&key=${API_KEY}`;
      const statsRes = await fetch(statsUrl);
      const statsData = await statsRes.json();
      
      if (statsData.error) {
        throw new Error(statsData.error.message || 'Failed to fetch video details');
      }
      
      for (const video of statsData.items || []) {
        setProgress(((videos.length + 1) / maxResults) * 100);
        setProgressText(`Fetching video ${videos.length + 1} of ${maxResults}: ${video.snippet.title.slice(0, 40)}...`);
        
        const duration = parseDuration(video.contentDetails?.duration || 'PT0S');
        
        videos.push({
          video_id: video.id,
          title: video.snippet.title,
          description: video.snippet.description,
          thumbnail: video.snippet.thumbnails?.high?.url || video.snippet.thumbnails?.default?.url,
          channel_title: video.snippet.channelTitle,
          published_at: video.snippet.publishedAt,
          duration_seconds: duration,
          view_count: parseInt(video.statistics?.viewCount || 0),
          like_count: parseInt(video.statistics?.likeCount || 0),
          comment_count: parseInt(video.statistics?.commentCount || 0),
          video_url: `https://www.youtube.com/watch?v=${video.id}`,
          transcript: null,
        });
        
        if (videos.length >= maxResults) break;
      }
      
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    
    return videos;
  };

  const parseDuration = (duration) => {
    const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return 0;
    const hours = parseInt(match[1] || 0);
    const minutes = parseInt(match[2] || 0);
    const seconds = parseInt(match[3] || 0);
    return hours * 3600 + minutes * 60 + seconds;
  };

  const handleDownload = async () => {
    if (!channelUrl.trim()) {
      setError('Please enter a YouTube channel URL');
      return;
    }
    
    setLoading(true);
    setError('');
    setProgress(0);
    setProgressText('Starting...');
    setDownloadData(null);
    
    try {
      const handle = extractChannelHandle(channelUrl.trim());
      setProgressText(`Finding channel: ${handle}...`);
      
      const channelId = await searchChannelId(handle);
      setProgressText(`Found channel, fetching videos...`);
      
      const videos = await getChannelVideos(channelId, Math.min(maxVideos, 100));
      
      setProgress(100);
      setProgressText(`Downloaded ${videos.length} videos!`);
      setDownloadData(videos);
      
    } catch (err) {
      setError(err.message || 'Failed to download channel data');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveFile = () => {
    if (!downloadData) return;
    
    const blob = new Blob([JSON.stringify(downloadData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const channelName = downloadData[0]?.channel_title || 'channel';
    a.download = `${channelName.replace(/[^a-z0-9]/gi, '_')}_videos.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="youtube-download">
      <div className="youtube-download-container">
        <div className="youtube-header">
          <h1>YouTube Channel Download</h1>
          <p className="youtube-subtitle">Download video metadata from any YouTube channel</p>
          <p className="youtube-api-note">
            Requires YouTube Data API v3 enabled at{' '}
            <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">
              Google Cloud Console
            </a>
          </p>
        </div>

        <div className="youtube-form">
          <div className="form-group">
            <label>Channel URL</label>
            <input
              type="text"
              placeholder="https://www.youtube.com/@veritasium"
              value={channelUrl}
              onChange={(e) => setChannelUrl(e.target.value)}
              disabled={loading}
            />
          </div>

          <div className="form-group">
            <label>Max Videos (1-100)</label>
            <input
              type="number"
              min="1"
              max="100"
              value={maxVideos}
              onChange={(e) => setMaxVideos(Math.min(100, Math.max(1, parseInt(e.target.value) || 1)))}
              disabled={loading}
            />
          </div>

          <button 
            className="download-btn" 
            onClick={handleDownload}
            disabled={loading || !channelUrl.trim()}
          >
            {loading ? 'Downloading...' : 'Download Channel Data'}
          </button>
        </div>

        {loading && (
          <div className="progress-container">
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <p className="progress-text">{progressText}</p>
          </div>
        )}

        {error && (
          <div className="error-message">{error}</div>
        )}

        {downloadData && (
          <div className="download-result">
            <div className="result-header">
              <h3>Download Complete!</h3>
              <p>{downloadData.length} videos from {downloadData[0]?.channel_title}</p>
            </div>
            
            <div className="result-preview">
              <h4>Preview (first 3 videos):</h4>
              {downloadData.slice(0, 3).map((video, i) => (
                <div key={i} className="preview-video">
                  <img src={video.thumbnail} alt="" className="preview-thumb" />
                  <div className="preview-info">
                    <span className="preview-title">{video.title}</span>
                    <span className="preview-stats">
                      {video.view_count.toLocaleString()} views · {video.like_count.toLocaleString()} likes
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <button className="save-btn" onClick={handleSaveFile}>
              Save JSON File
            </button>
          </div>
        )}

        <div className="youtube-footer">
          <span className="username-display">Logged in as {fullName}</span>
          <button onClick={onLogout} className="logout-btn">
            Log out
          </button>
        </div>
      </div>
    </div>
  );
}
