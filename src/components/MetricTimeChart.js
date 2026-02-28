import { useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

export default function MetricTimeChart({ data, metric }) {
  const [enlarged, setEnlarged] = useState(false);

  const formatDate = (dateStr) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' });
  };

  const formatValue = (val) => {
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(1)}K`;
    return val.toFixed(0);
  };

  const chartData = data
    .filter(d => d.date && d.value !== undefined)
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map(d => ({
      date: formatDate(d.date),
      value: d.value,
      title: d.title,
    }));

  const handleDownload = () => {
    const svg = document.querySelector('.metric-time-chart-wrap svg');
    if (!svg) return;
    
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();
    
    img.onload = () => {
      canvas.width = img.width * 2;
      canvas.height = img.height * 2;
      ctx.fillStyle = '#1a1a2e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      
      const a = document.createElement('a');
      a.download = `${metric}_vs_time.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
    };
    
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
  };

  const renderChart = (width, height) => (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
        <XAxis 
          dataKey="date" 
          stroke="rgba(255,255,255,0.5)" 
          fontSize={12}
          tick={{ fill: 'rgba(255,255,255,0.5)' }}
        />
        <YAxis 
          stroke="rgba(255,255,255,0.5)" 
          fontSize={12}
          tick={{ fill: 'rgba(255,255,255,0.5)' }}
          tickFormatter={formatValue}
        />
        <Tooltip
          contentStyle={{
            background: 'rgba(20, 20, 40, 0.95)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: '8px',
            color: '#fff',
          }}
          formatter={(value, name, props) => [
            formatValue(value),
            props.payload.title?.slice(0, 40) || metric
          ]}
        />
        <Line 
          type="monotone" 
          dataKey="value" 
          stroke="#818cf8" 
          strokeWidth={2}
          dot={{ fill: '#818cf8', strokeWidth: 0, r: 3 }}
          activeDot={{ fill: '#a5b4fc', strokeWidth: 0, r: 5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );

  return (
    <>
      <div className="metric-time-chart-wrap" onClick={() => setEnlarged(true)}>
        <div className="metric-time-chart-label">{metric} over time</div>
        {renderChart('100%', 200)}
      </div>

      {enlarged && (
        <div className="image-modal-overlay" onClick={() => setEnlarged(false)}>
          <div className="image-modal-content" onClick={e => e.stopPropagation()}>
            <button className="image-modal-close" onClick={() => setEnlarged(false)}>×</button>
            <div style={{ background: 'rgba(20,20,40,0.95)', borderRadius: '12px', padding: '1.5rem' }}>
              <div className="metric-time-chart-label" style={{ color: '#fff', marginBottom: '1rem' }}>
                {metric} over time
              </div>
              {renderChart('100%', 400)}
            </div>
            <div className="image-modal-actions">
              <button className="generated-image-btn" onClick={handleDownload}>
                Download Chart
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
