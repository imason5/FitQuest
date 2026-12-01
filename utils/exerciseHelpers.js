const Exercise = require("../models/Exercise.model");

async function storeExercise(apiData, searchTerm) {
  // Transform the API data into a format that the database can understand
  const transformedData = transformExerciseData(apiData);

  // Check to see if an exercise with the same name and muscle already exists in the database
  const existingExercise = await Exercise.findOne({
    name: transformedData.name,
    muscle: transformedData.muscle,
  });
  let exerciseId;

  // If exercise already exists, return its ID.
  if (existingExercise) {
    exerciseId = existingExercise._id;
    // Fill in equipment missed before API Ninjas renamed the field
    if (!existingExercise.equipment && transformedData.equipment) {
      existingExercise.equipment = transformedData.equipment;
      await existingExercise.save();
    }
  } else {
    const newExercise = await Exercise.create(transformedData);
    exerciseId = newExercise._id;
  }

  return exerciseId;
}

// API Ninjas used to send one "equipment", and now sends a list of "equipments"
function formatEquipment({ equipment, equipments }) {
  const items = Array.isArray(equipments) ? equipments : [equipment];
  return items
    .filter((item) => typeof item === "string" && item)
    .join(", ")
    .replace(/_/g, " ");
}

//Converts the API data into a format that the database can understand
function transformExerciseData(apiData) {
  return {
    name: apiData.name,
    type: apiData.type,
    muscle: apiData.muscle,
    equipment: formatEquipment(apiData),
    difficulty: apiData.difficulty,
    instructions: apiData.instructions,
  };
}

module.exports = {
  storeExercise,
  formatEquipment,
};
