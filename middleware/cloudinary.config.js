// the following 2 packages are needed in order for cloudinary to run
const cloudinary = require("cloudinary").v2;
const multer = require("multer");

// your three cloudinary keys will be passed here from your .env file
cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.CLOUD_API_KEY,
  api_secret: process.env.CLOUD_API_SECRET,
});

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// Files stay in memory until the rest of the form has been checked. Only then
// does the route send them to Cloudinary with uploadImage().
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
}).single("imageUrl");

// Checks the file's first bytes, as its name and type can be faked
const isImage = (buffer) =>
  buffer
    .subarray(0, 8)
    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || // png
  buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])); // jpg

// Puts any problem with the form in req.uploadError for the route to show
const parseForm = (req, res, next) => {
  parse(req, res, (error) => {
    if (error) {
      req.body = req.body || {};
      req.uploadError =
        error.code === "LIMIT_FILE_SIZE"
          ? "Profile picture must be smaller than 5MB."
          : "The form could not be read. Please try again.";
    } else if (req.file && !isImage(req.file.buffer)) {
      req.uploadError = "Profile picture must be a PNG or JPG image.";
    }
    next();
  });
};

const uploadImage = (buffer) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        { folder: "fittracker", allowed_formats: ["jpg", "png"] },
        (error, result) => (error ? reject(error) : resolve(result.secure_url))
      )
      .end(buffer);
  });

module.exports = { parseForm, uploadImage };
