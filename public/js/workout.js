document.addEventListener("DOMContentLoaded", () => {
  // ********************
  // Constants
  // ********************

  const WORKOUT_NAME = "My Workout"; // TODO: Change this to be dynamic, although it doesn't get used anywhere yet.

  const container = document.querySelector(".workout-container");
  const searchResults = document.getElementById("searchResults");
  const currentWorkout = document.getElementById("currentWorkout");
  const workoutMessage = document.getElementById("workout-message");

  // Each user has their own draft, in case they share a browser
  const DRAFT_KEY = `fitquest-draft-${container.dataset.userId}`;

  // ********************
  // The workout in progress
  // ********************

  // exercises: [{ exerciseId, name, sets: [{ weight, reps }] }]
  // Weight and reps are kept as typed, and only turned into numbers when saving.
  let workout = loadDraft() || newWorkout();

  function newWorkout() {
    return { clientId: createId(), notes: "", exercises: [] };
  }

  // crypto.randomUUID() only exists on https and localhost
  function createId() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
      ""
    );
  }

  // Drafts survive a refresh. Storage can be unavailable (e.g. private windows),
  // in which case the page still works, but without drafts.
  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(workout));
    } catch (error) {
      console.error("Could not save the draft:", error);
    }
  }

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch (error) {
      console.error("Could not clear the draft:", error);
    }
  }

  function loadDraft() {
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
      const isUsable =
        draft &&
        typeof draft.clientId === "string" &&
        Array.isArray(draft.exercises) &&
        draft.exercises.every((exercise) => Array.isArray(exercise.sets));
      return isUsable ? draft : null;
    } catch (error) {
      return null;
    }
  }

  // ********************
  // DOM manipulation functions
  // ********************

  // Makes text safe to put inside HTML, including inside quoted attributes
  function escapeHtml(value) {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return String(value).replace(/[&<>"']/g, (char) => entities[char]);
  }

  // Displays search results of the exercises. Creates a div for each exercise and appends it to the searchResults div in workout.ejs.
  function displaySearchResults(exercises) {
    searchResults.innerHTML = "";

    for (const exercise of exercises) {
      const div = document.createElement("div");
      div.classList.add("search-result");

      // Add data attributes to the buttons to store the exercise details for later use
      div.innerHTML = `
        <span>${escapeHtml(exercise.name)}</span>
        <button class="add-exercise" data-id="${escapeHtml(
          exercise._id
        )}" data-name="${escapeHtml(exercise.name)}">+</button>
        <button class="more-info" data-equipment="${escapeHtml(
          exercise.equipment || ""
        )}" data-instructions="${escapeHtml(
        exercise.instructions || ""
      )}">&#8505;</button>
      `;
      searchResults.appendChild(div);
    }
  }

  function createInput(className, placeholder, step, value) {
    const input = document.createElement("input");
    input.classList.add("form-control", className);
    input.type = "number";
    input.min = "0";
    input.step = step;
    input.placeholder = placeholder;
    input.value = value;
    return input;
  }

  // Creates a row for one set of an exercise
  function createSetRow(set, index) {
    const row = document.createElement("div");
    row.classList.add("row", "mb-3", "set-row");

    const cells = [
      document.createTextNode(index + 1),
      createInput("weight-input", "kg", "0.5", set.weight),
      createInput("reps-input", "reps", "1", set.reps),
    ];

    if (index > 0) {
      const deleteButton = document.createElement("button");
      deleteButton.classList.add("btn", "btn-danger", "delete-set-button");
      deleteButton.textContent = "-";
      cells.push(deleteButton);
    } else {
      cells.push(document.createTextNode(""));
    }

    for (const cell of cells) {
      const col = document.createElement("div");
      col.classList.add("col");
      col.appendChild(cell);
      row.appendChild(col);
    }
    return row;
  }

  function renderSets(card, exercise) {
    card
      .querySelector(".sets-row")
      .replaceChildren(...exercise.sets.map(createSetRow));
  }

  // Creates a card using the exercise-card-template in the HTML file
  function createCard(exercise) {
    const template = document.getElementById("exercise-card-template");
    const card = template.content.cloneNode(true).querySelector(".card");
    card.querySelector(".card-title").textContent = exercise.name;

    const removeButton = document.createElement("button");
    removeButton.classList.add("remove-exercise");
    removeButton.textContent = "X";
    card.querySelector(".card-actions").appendChild(removeButton);

    renderSets(card, exercise);
    return card;
  }

  function showMessage(text) {
    workoutMessage.textContent = text;
  }

  // Creates a modal and returns its content element
  function openModal(html) {
    const modal = document.createElement("div");
    modal.classList.add("modal");

    const modalContent = document.createElement("div");
    modalContent.classList.add("modal-content");
    modalContent.innerHTML = html;

    modal.appendChild(modalContent);
    document.body.appendChild(modal);
    return modalContent;
  }

  function closeModal(modalContent) {
    modalContent.closest(".modal").remove();
  }

  // Modal for showing exercise instructions and equipment
  function displayMoreInfoModal(equipment, instructions) {
    const equipmentText = equipment
      ? equipment.charAt(0).toUpperCase() + equipment.slice(1)
      : "None listed";
    const modalContent = openModal(`
      <h3>Instructions</h3>
      <p>${escapeHtml(instructions)}</p>
      <p><b>Equipment Needed: </b>${escapeHtml(equipmentText)}</p>
      <button class="close-modal">Close</button>
    `);
    modalContent
      .querySelector(".close-modal")
      .addEventListener("click", () => closeModal(modalContent));
  }

  // Asks for notes, then saves the workout
  function displayFinishModal(exercises) {
    const modalContent = openModal(`
      <h3>Workout Summary</h3>
      <p class="workout-notes-heading">Notes:</p>
      <textarea id="workout-notes" maxlength="2000"></textarea>
      <p class="warning-texts" role="alert"></p>
      <button class="save-notes close-modal">Finished</button>
      <button class="back-to-workout close-modal">Back</button>
    `);
    const notesInput = modalContent.querySelector("#workout-notes");
    const message = modalContent.querySelector(".warning-texts");
    const saveButton = modalContent.querySelector(".save-notes");
    const backButton = modalContent.querySelector(".back-to-workout");

    notesInput.value = workout.notes;
    notesInput.addEventListener("input", () => {
      workout.notes = notesInput.value;
      saveDraft();
    });
    backButton.addEventListener("click", () => closeModal(modalContent));

    saveButton.addEventListener("click", async () => {
      // No second click, and no more editing, while saving
      saveButton.disabled = backButton.disabled = notesInput.disabled = true;
      saveButton.textContent = "Saving...";
      message.textContent = "";
      try {
        const summary = await saveWorkout(exercises);
        clearDraft();
        displaySummary(modalContent, summary);
        triggerConfetti();
      } catch (error) {
        console.error("Error saving workout:", error);
        message.textContent = error.message;
        // Already saved with other contents: the next try saves a new workout
        if (error.status === 409) {
          workout.clientId = createId();
          saveDraft();
        }
        saveButton.disabled = backButton.disabled = notesInput.disabled = false;
        saveButton.textContent = "Try again";
      }
    });
  }

  function displaySummary(modalContent, summary) {
    const exerciseListHTML = summary.exercises
      .map(
        (exercise, index) => `
          <p class="exercise-summary-title">Exercise ${
            index + 1
          }: ${escapeHtml(exercise.name)}</p>
          <table>
            <tr class="exercise-summary-row">
              <th>Set</th>
              <th>kg</th>
              <th>Reps</th>
              <th>Points</th>
            </tr>
            ${exercise.sets
              .map(
                (set, setIndex) => `
                  <tr>
                    <td>${setIndex + 1}</td>
                    <td>${set.weight}</td>
                    <td>${set.reps}</td>
                    <td>${set.points}</td>
                  </tr>`
              )
              .join("")}
          </table>`
      )
      .join("");

    modalContent.innerHTML = `
      <h4>Workout Summary</h4>
      <p class="exercise-summary-bold">Total Weight: ${summary.totalWeight}kg</p>
      <p class="exercise-summary-bold">Total Points: ${summary.totalPoints}</p>
      ${exerciseListHTML}
      <p class="exercise-summary-bold">Notes:</p>
      ${escapeHtml(summary.notes)}
      <button class="close-modal">Close</button>
    `;
    modalContent
      .querySelector(".close-modal")
      .addEventListener("click", () => {
        window.location.href = "/profile"; // Redirect to profile page
      });
  }

  // ********************
  // API interaction functions
  // ********************

  // Sends a request and returns the JSON answer. Throws an error with a message for the user if it fails.
  async function requestJson(url, options) {
    let response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      throw new Error("Could not reach the server. Please try again.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(
        data.message || "Something went wrong. Please try again."
      );
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function saveWorkout(exercises) {
    return requestJson("/workout/save-workout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        clientId: workout.clientId,
        name: WORKOUT_NAME,
        notes: workout.notes,
        exercises,
      }),
    });
  }

  // ********************
  // HELPER FUNCTIONS
  // ********************

  // Turns what was typed into numbers, leaving out blank rows. Throws an error with a message for the user if something is missing.
  function getExercisesToSave() {
    if (!workout.exercises.length) {
      throw new Error("Add an exercise before finishing your workout.");
    }
    return workout.exercises.map(({ exerciseId, name, sets }) => {
      const filled = sets.filter((set) => set.weight !== "" || set.reps !== "");
      if (!filled.length) {
        throw new Error(`Add a set to ${name}, or remove it.`);
      }
      return {
        exerciseId,
        sets: filled.map((set) => {
          const weight = Number(set.weight); // blank means no weight, e.g. pushups
          const reps = Number(set.reps);
          if (!(weight >= 0 && weight <= 2000)) {
            throw new Error(`${name}: weight must be between 0 and 2000kg.`);
          }
          if (!(Number.isInteger(reps) && reps >= 1 && reps <= 1000)) {
            throw new Error(`${name}: reps must be between 1 and 1000.`);
          }
          return { weight, reps };
        }),
      };
    });
  }

  function triggerConfetti() {
    // The confetti script comes from another site, so it may not have loaded
    if (typeof confetti !== "function") {
      return;
    }
    const defaults = {
      spread: 360,
      ticks: 150, // Effect duration
      gravity: 0,
      decay: 0.94,
      startVelocity: 20, // Speed of confetti
      shapes: ["star"],
      colors: ["FFE400", "FFBD00", "E89400", "FFCA6C", "FDFFB8"],
    };

    const shoot = () => {
      confetti({
        ...defaults,
        particleCount: 60,
        scalar: 1.2,
        shapes: ["star"],
      });

      confetti({
        ...defaults,
        particleCount: 10,
        scalar: 0.75,
        shapes: ["circle"],
      });
    };

    setTimeout(shoot, 0);
    setTimeout(shoot, 100);
    setTimeout(shoot, 200);
    setTimeout(shoot, 800);
    setTimeout(shoot, 1000);
  }

  // ********************
  // Event handlers
  // ********************

  async function onSearchFormSubmit(e) {
    e.preventDefault();
    const search = document.getElementById("search").value;
    try {
      const exercises = await requestJson(
        `/workout/search?search=${encodeURIComponent(search)}`
      );
      displaySearchResults(exercises);
    } catch (error) {
      searchResults.textContent = error.message;
    }
  }

  function onSearchResultsClick(event) {
    const { classList, dataset } = event.target;
    if (classList.contains("more-info")) {
      displayMoreInfoModal(dataset.equipment, dataset.instructions);
    } else if (classList.contains("add-exercise")) {
      const exercise = {
        exerciseId: dataset.id,
        name: dataset.name,
        sets: [{ weight: "", reps: "" }],
      };
      workout.exercises.push(exercise);
      currentWorkout.appendChild(createCard(exercise));
      showMessage("");
      saveDraft();
    }
  }

  // Finds the card, exercise and set that an event in the current workout is about
  function locate(target) {
    const card = target.closest(".card");
    if (!card) {
      return null;
    }
    const cardIndex = Array.from(currentWorkout.children).indexOf(card);
    const row = target.closest(".set-row");
    const setIndex = row ? Array.from(row.parentElement.children).indexOf(row) : -1;
    return { card, cardIndex, exercise: workout.exercises[cardIndex], setIndex };
  }

  function onCurrentWorkoutClick(event) {
    const found = locate(event.target);
    if (!found) {
      return;
    }
    const { card, cardIndex, exercise, setIndex } = found;
    const { classList } = event.target;

    if (classList.contains("add-set-button")) {
      exercise.sets.push({ weight: "", reps: "" });
      renderSets(card, exercise);
    } else if (classList.contains("delete-set-button")) {
      exercise.sets.splice(setIndex, 1);
      renderSets(card, exercise);
    } else if (classList.contains("remove-exercise")) {
      workout.exercises.splice(cardIndex, 1);
      card.remove();
    } else {
      return;
    }
    showMessage("");
    saveDraft();
  }

  function onCurrentWorkoutInput(event) {
    const { exercise, setIndex } = locate(event.target);
    const field = event.target.classList.contains("weight-input")
      ? "weight"
      : "reps";
    exercise.sets[setIndex][field] = event.target.value;
    showMessage("");
    saveDraft();
  }

  function onFinishWorkoutButtonClick() {
    try {
      displayFinishModal(getExercisesToSave());
    } catch (error) {
      showMessage(error.message);
    }
  }

  // ********************
  // Event listeners
  // ********************
  document
    .getElementById("searchForm")
    .addEventListener("submit", onSearchFormSubmit);

  searchResults.addEventListener("click", onSearchResultsClick);
  currentWorkout.addEventListener("click", onCurrentWorkoutClick);
  currentWorkout.addEventListener("input", onCurrentWorkoutInput);

  document
    .getElementById("finish-workout")
    .addEventListener("click", onFinishWorkoutButtonClick);

  // ********************
  // Initialization
  // ********************

  currentWorkout.append(...workout.exercises.map(createCard));
});
