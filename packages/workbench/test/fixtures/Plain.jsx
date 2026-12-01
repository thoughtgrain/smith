import React from 'react';

export function Banner({ items }) {
  return (
    <>
      <div style={{ padding: 16, background: 'white' }} role='status'>
        <strong>Heads up:</strong> things changed.
      </div>
      <ul>
        {items.map((item) => (
          <li key={item.id} className='py-2'>
            {item.label}
          </li>
        ))}
      </ul>
    </>
  );
}
