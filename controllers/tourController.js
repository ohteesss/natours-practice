const multer = require('multer');

const { v2: cloudinary } = require('cloudinary');
const Tour = require('./../models/tourModel');
const catchAsync = require('./../utils/catchAsync');
const AppError = require('../utils/appError');
const factory = require('./handlerFactory');
// const tours = JSON.parse(
//   fs.readFileSync(`${__dirname}/../dev-data/data/tours-simple.json`)
// );
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const multerStorage = multer.memoryStorage();

const multerFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image')) {
    cb(null, true);
  } else {
    cb(new AppError('Not an image! Please upload only images', 400), false);
  }
};

const upload = multer({
  storage: multerStorage,
  fileFilter: multerFilter,
});

exports.uploadTourImages = upload.fields([
  { name: 'imageCover', maxCount: 1 },
  {
    name: 'images',
    maxCount: 3,
  },
]);

exports.uploadTourImagesToCloudinary = async (req, res, next) => {
  if (!req.files) return next(new AppError('Please upload an image', 400));
  // console.log(req.files);
  req.body.images = [];

  try {
    await Promise.all(
      req.files.images.map(async (file, i) => {
        const stream = await cloudinary.uploader.upload_stream(
          {
            folder: 'tours',
            public_id: `${req.params.id}-${Date.now()}-${i + 1}`,
            format: 'jpg',
          },
          (error, result) => {
            if (error) {
              return next(
                new AppError('Error uploading image to Cloudinary', 500)
              );
            }
            console.log('result2:', result);
            req.body.images.push(result.display_name);
          }
        );
        stream.end(file.buffer);
      })
    );
    const stream = await cloudinary.uploader.upload_stream(
      {
        folder: 'tours',
        public_id: `${req.params.id}-${Date.now()}-cover`,
        format: 'jpg',
      },
      (error, result) => {
        if (error) {
          console.log(error);
          return next(new AppError('Error uploading image to Cloudinary', 500));
        }
        console.log('result1:', result);
        req.body.imageCover = result.display_name;
        next();
      }
    );
    stream.end(req.files.imageCover[0].buffer);
  } catch (err) {
    return next(new AppError('Error uploading image to Cloudinary', 500));
  }
};

exports.aliasTopTours = async (req, res, next) => {
  req.query.limit = '5';
  req.query.sort = '-ratingsAverage,price';
  req.query.fields = 'name,price,ratingsAverage,summary,difficulty';

  next();
};

exports.getAllTours = factory.getAll(Tour);

// exports.checkId = (req, res, next, val) => {
//   if (val > tours.length) {
//     return res.status(404).json({
//       status: 'fail',
//       message: 'Invalid ID',
//     });
//   }
//   next();
// };

exports.checkBody = (req, res, next) => {
  if (!req.body.name || !req.body.price) {
    return res.status(400).json({
      status: 'failed',
      message: 'Please ensure name and price is attached',
    });
  }

  next();
};

exports.getTour = factory.getOne(Tour, {
  path: 'reviews',
});

exports.createTour = factory.createOne(Tour);

exports.updateTour = factory.updateOne(Tour);

exports.deleteTour = factory.deleteOne(Tour);

exports.getTourStats = catchAsync(async (req, res, next) => {
  const stats = await Tour.aggregate()
    .match({ ratingAverage: { $gte: 4.5 } })
    .group({
      // _id: { $toUpper: '$difficulty' },
      _id: '$difficulty',
      numTours: { $sum: 1 },
      numRatings: { $sum: '$ratingsQuantity' },
      avgRating: { $avg: '$ratingAverage' },
      avgPrice: { $avg: '$price' },
      minPrice: { $min: '$price' },
      maxPrice: { $max: '$price' },
    })
    .sort({ avgPrice: 1 });
  // .match({ _id: { $ne: 'easy' } });

  res.status(200).json({
    status: 'success',
    data: {
      stats,
    },
  });
});

exports.getToursWithin = catchAsync(async (req, res, next) => {
  const { latlng, distance, unit } = req.query;
  const [lat, lng] = latlng.split(',');

  const radius = unit === 'mi' ? distance / 3963.2 : distance / 6378.1;

  if (!lat || !lng) {
    return next(
      new AppError(
        'Please provide latitude and longitude in the format lat,lng'
      )
    );
  }

  console.log(distance, latlng, unit);
  const tours = await Tour.find({
    startLocation: {
      $geoWithin: {
        $centerSphere: [[lng, lat], radius],
      },
    },
  });

  res.status(200).json({
    status: 'success',
    results: tours.length,
    data: {
      data: tours,
    },
  });
});

exports.getDistances = catchAsync(async (req, res, next) => {
  const { latlng, unit } = req.query;
  const [lat, lng] = latlng.split(',');

  const multiplier = unit === 'mi' ? 0.000621371 : 0.001;

  if (!lat || !lng) {
    return next(
      new AppError(
        'Please provide latitude and longitude in the format lat,lng'
      )
    );
  }

  const distances = await Tour.aggregate([
    {
      $geoNear: {
        near: {
          type: 'Point',
          coordinates: [lng * 1, lat * 1],
        },
        distanceField: 'distance',
        distanceMultiplier: multiplier,
      },
    },
    {
      $project: {
        distance: 1,
        name: 1,
      },
    },
  ]);

  res.status(200).json({
    status: 'success',
    results: distances.length,
    data: {
      data: distances,
    },
  });
});

exports.getMonthlyPlan = catchAsync(async (req, res, next) => {
  const year = +req.params.year;

  const plan = await Tour.aggregate([
    {
      $unwind: '$startDates',
    },
    {
      $match: {
        startDates: {
          $gte: new Date(`${year}-01-01`),
          $lte: new Date(`${year}-12-31`),
        },
      },
    },
    {
      $group: {
        _id: { $month: '$startDates' },
        numTourStarts: { $sum: 1 },
        tours: { $push: '$name' },
      },
    },
    {
      $addFields: { month: '$_id' },
    },
    {
      $project: {
        _id: 0,
      },
    },
    {
      $sort: {
        numTourStarts: -1,
      },
    },
    {
      $limit: 6,
    },
  ]);
  res.status(200).json({
    status: 'success',
    results: plan.length,
    data: {
      plan,
    },
  });
});
