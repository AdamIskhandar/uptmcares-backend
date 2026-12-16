import dns from 'dns';
import mongoose from 'mongoose';

// Atlas "mongodb+srv://" links need a DNS SRV lookup. Some networks (campus Wi-Fi, some
// routers and ISPs) refuse it and you get "querySrv ECONNREFUSED". To avoid that, Node
// asks Google and Cloudflare DNS instead. Change the servers with DNS_SERVERS in .env,
// or set DNS_SERVERS= (empty) to use your network's own DNS.
function useReliableDns(uri) {
  if (!uri.startsWith('mongodb+srv://')) return;
  const servers = (process.env.DNS_SERVERS ?? '8.8.8.8,1.1.1.1')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (servers.length) dns.setServers(servers);
}

async function connectDB(uri) {
  if (!uri) throw new Error('MONGO_URI is not set. Copy .env.example to .env and fill it in.');
  useReliableDns(uri);
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  console.log(`MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);
}

export default connectDB;
