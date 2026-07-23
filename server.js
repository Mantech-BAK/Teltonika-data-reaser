const net = require("net");
const { parseAvlPacket } = require("./codec8").default;

const PORT = process.env.PORT || 5000;

const IO_NAMES = {
  239: "ignition",     
  240: "movement",       
  1: "digital_input_1",
  9: "analog_input_1",
  16: "total_odometer",
  17: "axis_x",
  18: "axis_y",
  19: "axis_z",
  21: "gsm_signal",
  66: "external_voltage",
  67: "battery_voltage",
  200: "sleep_mode",
  247: "crash_detection",
  253: "eco_driving",    
};

function decodeIO(io) {
  const decoded = {};
  for (const [id, value] of Object.entries(io)) {
    const key = IO_NAMES[id] || `io_${id}`;
    decoded[key] = typeof value === "bigint" ? value.toString() : value;
  }
  return decoded;
}

async function handlePositionRecord(imei, record) {
  const decodedIO = decodeIO(record.io);
  console.log(`[${imei}] ${record.timestamp.toISOString()}`, {
    lat: record.gps.latitude,
    lon: record.gps.longitude,
    speed: record.gps.speed,
    ignition: decodedIO.ignition,
    ...decodedIO,
  });
 
}

const server = net.createServer((socket) => {
  let imei = null;
  let stage = "awaiting_imei";
  let buffer = Buffer.alloc(0);

  socket.on("data", async (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    if (stage === "awaiting_imei") {
      if (buffer.length < 2) return;
      const imeiLength = buffer.readUInt16BE(0);
      if (buffer.length < 2 + imeiLength) return;

      imei = buffer.subarray(2, 2 + imeiLength).toString("ascii");
      buffer = buffer.subarray(2 + imeiLength);

      console.log(`Device connected, IMEI: ${imei}`);
      socket.write(Buffer.from([0x01]));
      stage = "streaming";
      return;
    }

   
    if (buffer.length < 8) return; 

    const dataFieldLength = buffer.readUInt32BE(4);
    const totalPacketLength = 8 + dataFieldLength + 4; 
    if (buffer.length < totalPacketLength) return; 

    const packet = buffer.subarray(0, totalPacketLength);
    buffer = buffer.subarray(totalPacketLength);

    try {
      const parsed = parseAvlPacket(packet);
      if (!parsed.crcValid) {
        console.error(`[${imei}] CRC mismatch, dropping packet`);
        return;
      }

      for (const record of parsed.records) {
        await handlePositionRecord(imei, record);
      }

      const ack = Buffer.alloc(4);
      ack.writeUInt32BE(parsed.numberOfData, 0);
      socket.write(ack);
    } catch (err) {
      console.error(`[${imei}] Failed to parse AVL packet:`, err.message);
    }
  });

  socket.on("close", () => {
    console.log(`Device disconnected, IMEI: ${imei || "unknown"}`);
  });

  socket.on("error", (err) => {
    console.error(`Socket error (${imei || "unknown"}):`, err.message);
  });
});

server.listen(PORT, () => {
  console.log(`FMB920 ingestion server listening on port ${PORT}`);
});