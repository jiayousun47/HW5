export default function VideoCard({ video }) {
  const handleClick = () => {
    if (video.video_url) {
      window.open(video.video_url, '_blank', 'noopener,noreferrer');
    }
  };

  const formatNumber = (num) => {
    if (!num) return '0';
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return num.toString();
  };

  return (
    <div className="video-card" onClick={handleClick}>
      <img 
        src={video.thumbnail || `https://img.youtube.com/vi/${video.video_id}/hqdefault.jpg`}
        alt=""
        className="video-card-thumbnail"
        onError={(e) => {
          e.target.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 68"><rect fill="%23333" width="120" height="68"/><text x="60" y="38" text-anchor="middle" fill="%23666" font-size="12">No thumbnail</text></svg>';
        }}
      />
      <div className="video-card-info">
        <span className="video-card-title">{video.title}</span>
        <span className="video-card-meta">
          {formatNumber(video.view_count)} views · {formatNumber(video.like_count)} likes
        </span>
        <span className="video-card-play">▶ Click to play on YouTube</span>
      </div>
    </div>
  );
}
