const CODEC8 = 0x08;
const CODEC8_EXT = 0x8e;
function crc16(buf) {
  let crc = 0x0000;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let b = 0; b < 8; b++) {
      if (crc & 0x0001) {
        crc = (crc >>> 1) ^ 0xa001;
      } else {
        crc = crc >>> 1;
      }
    }
  }
  return crc & 0xffff;
}

function parseIOElements(buf, offset, extended) {
  const io = {};
  const idSize = extended ? 2 : 1;
  const countSize = extended ? 2 : 1;

  const eventIoId = extended ? buf.readUInt16BE(offset) : buf.readUInt8(offset);
  offset += idSize;

  const totalIoCount = extended ? buf.readUInt16BE(offset) : buf.readUInt8(offset);
  offset += countSize;

  const readGroup = (byteSize) => {
    const count = extended ? buf.readUInt16BE(offset) : buf.readUInt8(offset);
    offset += countSize;
    for (let i = 0; i < count; i++) {
      const id = extended ? buf.readUInt16BE(offset) : buf.readUInt8(offset);
      offset += idSize;
      let value;
      switch (byteSize) {
        case 1: value = buf.readUInt8(offset); break;
        case 2: value = buf.readUInt16BE(offset); break;
        case 4: value = buf.readUInt32BE(offset); break;
        case 8: value = buf.readBigUInt64BE(offset); break;
        default: throw new Error("Unsupported IO element size");
      }
      offset += byteSize;
      io[id] = value;
    }
  };

  readGroup(1); 
  readGroup(2); 
  readGroup(4); 
  readGroup(8); 

  return { eventIoId, totalIoCount, io, offset };
}

function parseAvlRecord(buf, offset, extended) {
  const timestampMs = Number(buf.readBigUInt64BE(offset));
  offset += 8;
  const priority = buf.readUInt8(offset);
  offset += 1;

  // GPS element
  const longitude = buf.readInt32BE(offset) / 10000000;
  offset += 4;
  const latitude = buf.readInt32BE(offset) / 10000000;
  offset += 4;
  const altitude = buf.readInt16BE(offset);
  offset += 2;
  const angle = buf.readUInt16BE(offset);
  offset += 2;
  const satellites = buf.readUInt8(offset);
  offset += 1;
  const speed = buf.readUInt16BE(offset);
  offset += 2;

  const ioResult = parseIOElements(buf, offset, extended);
  offset = ioResult.offset;

  return {
    record: {
      timestamp: new Date(timestampMs),
      priority,
      gps: { longitude, latitude, altitude, angle, satellites, speed },
      io: ioResult.io,
    },
    offset,
  };
}

function parseAvlPacket(buf) {
  const preamble = buf.readUInt32BE(0); 
  const dataFieldLength = buf.readUInt32BE(4);
  const codecId = buf.readUInt8(8);
  const numberOfData1 = buf.readUInt8(9);

  const extended = codecId === CODEC8_EXT;
  let offset = 10;
  const records = [];

  for (let i = 0; i < numberOfData1; i++) {
    const { record, offset: nextOffset } = parseAvlRecord(buf, offset, extended);
    records.push(record);
    offset = nextOffset;
  }

  const numberOfData2 = buf.readUInt8(offset);
  offset += 1;
  const crcExpected = buf.readUInt32BE(offset + 0) & 0xffff; 
  const crcActual = crc16(buf.subarray(8, offset));

  return {
    preamble,
    dataFieldLength,
    codecId,
    extended,
    numberOfData: numberOfData1,
    numberOfData2,
    records,
    crcValid: crcExpected === crcActual,
    crcExpected,
    crcActual,
  };
}

export default { parseAvlPacket, crc16, CODEC8, CODEC8_EXT };
