import { memo } from 'react';
import { Lapland, NewYear, Christmas } from './Winter';
import { Fuji, Holland, Paris } from './Spring';
import { Aegean, Rio, Tuscany } from './Summer';
import { Rockies, Giza, Mexico } from './Autumn';
import './postcards.css';

// In calendar order. Each palette runs from the sky to the foreground.
const postcards = [
  [Lapland, '#ceecf7', '#8ddbcf', '#fbe4ab', '#a5ccdf', '#6e9ab9', '#397597', '#143c56', '#27588b'],
  [NewYear, '#ffe6d6', '#ffcc83', '#ff7640', '#efb372', '#b86146', '#46736c', '#243944', '#953d42'],
  [Fuji, '#ffe4e6', '#fddcd3', '#fa8274', '#ccabc3', '#8d90bc', '#4f6696', '#253760', '#73496c'],
  [Holland, '#e8f6dd', '#addde6', '#ffd059', '#adc875', '#6f9b64', '#3c815e', '#154857', '#216d73'],
  [Paris, '#e0f1e4', '#ffe3ae', '#ffac59', '#abcbad', '#69978d', '#4a8984', '#1d4952', '#476378'],
  [Aegean, '#def6fc', '#96dafa', '#ffcf60', '#92bfd3', '#5381af', '#2c6b9e', '#153e67', '#215d91'],
  [Rio, '#d9f8e9', '#ffdf9b', '#ff925a', '#8fcdb1', '#4ba39a', '#147464', '#104350', '#13647c'],
  [Tuscany, '#fff0ca', '#ffd292', '#ff9244', '#ebb46c', '#b98a47', '#77813d', '#244e40', '#875d47'],
  [Rockies, '#fcebd9', '#ffd39c', '#ff9152', '#d6a28a', '#758690', '#365d69', '#163e4b', '#744458'],
  [Giza, '#ffedd3', '#ffbd86', '#fff1ad', '#e5a466', '#bc5f36', '#8d4837', '#492e41', '#863f40'],
  [Mexico, '#f4e7ff', '#f6c2c0', '#ffbc40', '#b489ac', '#885490', '#6a3e6c', '#412851', '#703381'],
  [Christmas, '#e0eff1', '#ffdbab', '#ffb45b', '#9abcc7', '#549098', '#25605b', '#123e48', '#23526b']
];

function Postcard({ month }) {
  const [Scene, sky, horizon, sun, far, ridge, hill, ink, dusk] = postcards[month];
  return (
    <div className="postcard-art" aria-hidden="true" style={{
      '--sky-start': sky, '--sky-end': horizon, '--sun': sun, '--dusk': dusk,
      '--day-far': far, '--day-ridge': ridge, '--day-hill': hill, '--day-ink': ink
    }}>
      <svg key={month} viewBox="0 0 640 168" preserveAspectRatio="xMaxYMax meet" focusable="false">
        <Scene />
      </svg>
    </div>
  );
}

export default memo(Postcard);
