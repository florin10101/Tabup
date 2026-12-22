/**
 * Multipart parser compatible with Firebase Cloud Functions and local Express.
 *
 * Firebase drains the request stream before handlers run, so Multer/Busboy
 * piping fails with "Unexpected end of form". Prefer req.rawBody when present.
 */
const Busboy = require('busboy');

const DEFAULT_LIMITS = { fileSize: 10 * 1024 * 1024 };

function resolveRawBody(req) {
  if (req.rawBody && Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string' && req.body.length) {
    return Buffer.from(req.body);
  }
  return null;
}

/**
 * @param {string} fieldName - Form field name expected for the file (e.g. 'file')
 * @param {{ fileSize?: number }} [limits]
 */
function single(fieldName, limits = DEFAULT_LIMITS) {
  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      return next();
    }

    let bb;
    try {
      bb = Busboy({ headers: req.headers, limits });
    } catch (err) {
      return next(err);
    }

    const fields = Object.create(null);
    let file = null;
    let fileTooLarge = false;
    let settled = false;

    const done = (err) => {
      if (settled) return;
      settled = true;
      if (err) return next(err);
      req.body = { ...(typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {}), ...fields };
      if (file) req.file = file;
      next();
    };

    bb.on('file', (name, stream, info) => {
      if (name !== fieldName) {
        stream.resume();
        return;
      }

      const chunks = [];
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.on('limit', () => {
        fileTooLarge = true;
        stream.resume();
      });
      stream.on('end', () => {
        if (fileTooLarge) return;
        const buffer = Buffer.concat(chunks);
        file = {
          fieldname: name,
          originalname: info.filename || 'upload',
          encoding: info.encoding,
          mimetype: info.mimeType || 'application/octet-stream',
          buffer,
          size: buffer.length,
        };
      });
    });

    bb.on('field', (name, value) => {
      fields[name] = value;
    });

    bb.on('error', (err) => done(err));
    bb.on('finish', () => {
      if (fileTooLarge) {
        return done(Object.assign(new Error('File too large'), { code: 'LIMIT_FILE_SIZE', status: 413 }));
      }
      done();
    });

    const rawBody = resolveRawBody(req);
    if (rawBody) {
      bb.end(rawBody);
      return;
    }

    // Local Express / streamed request
    req.pipe(bb);
  };
}

/**
 * @param {string} fieldName - Form field name expected for files (e.g. 'file')
 * @param {{ fileSize?: number, files?: number }} [limits]
 */
function array(fieldName, limits = { ...DEFAULT_LIMITS, files: 20 }) {
  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      return next();
    }

    let bb;
    try {
      bb = Busboy({ headers: req.headers, limits });
    } catch (err) {
      return next(err);
    }

    const fields = Object.create(null);
    const files = [];
    let fileTooLarge = false;
    let tooManyFiles = false;
    let settled = false;

    const done = (err) => {
      if (settled) return;
      settled = true;
      if (err) return next(err);
      req.body = { ...(typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {}), ...fields };
      req.files = files;
      if (files[0]) req.file = files[0];
      next();
    };

    bb.on('file', (name, stream, info) => {
      if (name !== fieldName) {
        stream.resume();
        return;
      }
      if (files.length >= (limits.files || 20)) {
        tooManyFiles = true;
        stream.resume();
        return;
      }

      const chunks = [];
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.on('limit', () => {
        fileTooLarge = true;
        stream.resume();
      });
      stream.on('end', () => {
        if (fileTooLarge || tooManyFiles) return;
        const buffer = Buffer.concat(chunks);
        files.push({
          fieldname: name,
          originalname: info.filename || 'upload',
          encoding: info.encoding,
          mimetype: info.mimeType || 'application/octet-stream',
          buffer,
          size: buffer.length,
        });
      });
    });

    bb.on('field', (name, value) => {
      fields[name] = value;
    });

    bb.on('error', (err) => done(err));
    bb.on('finish', () => {
      if (fileTooLarge) {
        return done(Object.assign(new Error('File too large'), { code: 'LIMIT_FILE_SIZE', status: 413 }));
      }
      if (tooManyFiles) {
        return done(Object.assign(new Error('Too many pages for one expense'), { status: 400 }));
      }
      done();
    });

    const rawBody = resolveRawBody(req);
    if (rawBody) {
      bb.end(rawBody);
      return;
    }

    req.pipe(bb);
  };
}

module.exports = { single, array };
