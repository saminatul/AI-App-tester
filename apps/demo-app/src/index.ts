import { createApp } from './app';

const port = Number(process.env.PORT || 3001);
createApp().listen(port, '0.0.0.0', () => {
  console.log(`Vale & Thread demo listening on ${port}`);
});
