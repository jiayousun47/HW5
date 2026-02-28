import { useState } from 'react';

export default function GeneratedImage({ imageData }) {
  const [enlarged, setEnlarged] = useState(false);

  const imageSrc = imageData.url || (imageData.data 
    ? `data:${imageData.mimeType || 'image/png'};base64,${imageData.data}`
    : null);

  if (!imageSrc) return null;

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = imageSrc;
    a.download = imageData.filename || 'generated_image.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <>
      <div className="generated-image-wrap">
        <img 
          src={imageSrc}
          alt={imageData.prompt || 'Generated image'}
          className="generated-image"
          onClick={() => setEnlarged(true)}
        />
        <div className="generated-image-actions">
          <button className="generated-image-btn" onClick={handleDownload}>
            Download
          </button>
          <button className="generated-image-btn" onClick={() => setEnlarged(true)}>
            Enlarge
          </button>
        </div>
      </div>

      {enlarged && (
        <div className="image-modal-overlay" onClick={() => setEnlarged(false)}>
          <div className="image-modal-content" onClick={e => e.stopPropagation()}>
            <button className="image-modal-close" onClick={() => setEnlarged(false)}>×</button>
            <img 
              src={imageSrc}
              alt={imageData.prompt || 'Generated image'}
              className="image-modal-img"
            />
            <div className="image-modal-actions">
              <button className="generated-image-btn" onClick={handleDownload}>
                Download
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
