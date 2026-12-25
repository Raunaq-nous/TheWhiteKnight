// Career moments to practise. Each one asks for a decision, then shows this week and three years on.
// The stories are invented and are one way it could go. They are written to show what each choice costs, not to predict.

export const KINDS = [
  { id: "ask", name: "Asking for more", paint: "yellow", shape: 1 },
  { id: "conflict", name: "Conflict", paint: "pink", shape: 2 },
  { id: "lead", name: "Leading people", paint: "blue", shape: 3 },
  { id: "fail", name: "Getting it wrong", paint: "orange", shape: 4 },
  { id: "dark", name: "Deciding without knowing", paint: "mint", shape: 5 },
  { id: "sell", name: "Winning people over", paint: "yellow", shape: 6 },
  { id: "start", name: "Starting from zero", paint: "blue", shape: 7 },
  { id: "no", name: "Saying no", paint: "pink", shape: 8 },
] as const;
export type Kind = (typeof KINDS)[number]["id"];
export const kindOf = (id: string) => KINDS.find(k => k.id === id) ?? KINDS[4];

export type Way = { do: string; week: string; years: string };
export type Scene = {
  id: string; kind: Kind; title: string; story: string; ask: string; ways: Way[];
  lesson: { text: string; key: string; plain: string; ask: string };
  mine?: boolean;
};

export const SCENES: Scene[] = [
  { id: "offer", kind: "ask", title: "The offer is lower than you hoped", ask: "What do you say?",
    story: "They call on a Thursday. They want you. The pay is 12% under the number in your head, and they would like an answer by Monday. You like the team.",
    ways: [
      { do: "Say yes now, before they change their mind.", week: "Relief. Your new manager is happy. On Tuesday you learn they had room to go higher.", years: "Each raise was a share of that first number. You are still behind, and you never found out what a calm question would have done." },
      { do: "Ask what the number is based on, and name yours with one reason.", week: "A quiet Friday. On Monday they come up by 7% and add a review after six months.", years: "The six month review happened because it was written down. You now ask that question every time, and it no longer scares you." },
      { do: "Tell them another company is paying more, though it is not true.", week: "They ask which company. You say you cannot share it. They match the number, a little colder than before.", years: "The money was real. So was the small doubt. In a small field, the person who hired you is now on the panel for the job you want." },
    ],
    lesson: { text: "Ask what a number is based on before you name your own. You are looking for the reason behind it.", key: "reason", plain: "A number has a reason. Once you know it, you can both work on it.", ask: "What do you look for behind the first number?" } },
  { id: "credit", kind: "conflict", title: "Someone presents your work as theirs", ask: "What do you do?",
    story: "In front of eleven people, a colleague shows the analysis you finished at midnight. They say \"I put this together\". Your manager nods. Nobody looks at you.",
    ways: [
      { do: "Say nothing, and remember it.", week: "You are polite and tired. They ask you for the next one.", years: "It became a pattern, because it worked. When the promotion came, people knew their name for your work." },
      { do: "Speak to them alone that day: say what you saw and what you want next time.", week: "An awkward ten minutes. They say they did not think. In the next meeting they say your name.", years: "They became the person who tells others about your work. You learned you can say a hard thing in a normal voice." },
      { do: "Correct them in the room.", week: "Everyone knows it was yours. The room goes quiet, and the point of the meeting is lost.", years: "Nobody took your work again. For a year, some people checked with you before saying anything at all." },
    ],
    lesson: { text: "Raise it the same day, in private, with what you saw and what you want next time.", key: "in private", plain: "People can change course when they do not have to defend themselves in front of others.", ask: "Where do you first raise it when somebody takes the credit?" } },
  { id: "firstteam", kind: "lead", title: "Your best person is slowing everyone down", ask: "What do you try first?",
    story: "You have led this team for two months. The most skilled person on it answers questions with a sigh. Two others have stopped asking. The work is late, and it is not their work that is late.",
    ways: [
      { do: "Let it go. You cannot afford to lose them.", week: "Nothing changes, and it is a calm week.", years: "They stayed. Four others did not. You spent most of year two hiring." },
      { do: "Tell them what it costs, with two examples, and ask what is behind it.", week: "They are surprised, then annoyed. On Friday they say they have been doing two jobs since spring.", years: "You split the job in two. They teach now, a little gruffly. The team can lose any one person and keep going." },
      { do: "Do their part of the helping yourself, in the evenings.", week: "The questions get answered. You go to bed at one.", years: "The team learned to come to you for everything. You were praised for it, and could not be moved up because of it." },
    ],
    lesson: { text: "Say what the behaviour costs, give two examples, then ask what is behind it.", key: "ask what is behind it", plain: "A pattern usually has a cause you cannot see from outside.", ask: "You named the cost and gave two examples. What do you do next?" } },
  { id: "mistake", kind: "fail", title: "You sent the wrong numbers to a client", ask: "What is your next move?",
    story: "It is 6 pm. You see it: one column was from last year. The client has had the file for four hours. Nobody else has noticed.",
    ways: [
      { do: "Fix the file and quietly send a \"new version\".", week: "Nobody says anything. You check your inbox all weekend.", years: "It held, until a different file, when the client asked what else had been a new version. That was a long afternoon." },
      { do: "Call the client now: what was wrong, what it changes, when they get the right one.", week: "A short, cold call. The right file is there by nine. Your manager hears it from you first.", years: "They still ask for you by name. When you say something is right, they do not check it." },
      { do: "Tell your manager and ask what to do.", week: "They make the call. It is handled well, and you listen in.", years: "You learned how it is done. It took you another two years to make that call yourself." },
    ],
    lesson: { text: "When you find your own mistake, say three things: what was wrong, what it changes, and when it will be right.", key: "what it changes", plain: "The other person has to act on the mistake, so tell them its effect as well as its cause.", ask: "You say what was wrong and when it will be right. What is the third thing?" } },
  { id: "twojobs", kind: "dark", title: "A safe job, or a strange one", ask: "Which way?",
    story: "Two offers. One is a known company, a clear title and the work you already do. The other is nine people, a role nobody has done before, and a founder who answers questions with questions.",
    ways: [
      { do: "Take the safe one.", week: "Your family is pleased. You know how to do the work on day one.", years: "You are good and well paid. You have faced one kind of problem many times, and you can feel it in interviews." },
      { do: "Take the strange one.", week: "No desk, no process, three problems by lunch.", years: "The company sold for very little. You had hired, fired, sold and shipped. People now ask what you can do, not where you worked." },
      { do: "Ask the strange one for two days of real work together before you decide.", week: "They say yes. On the second day you see how they argue.", years: "You chose with open eyes. Whichever way you went, you could say why, and you have used that test ever since." },
    ],
    lesson: { text: "When you cannot know, look for a small test that shows you the real thing before you commit.", key: "small test", plain: "A cheap trial tells you more than a long list of pros and cons.", ask: "You cannot know which is better. What do you look for?" } },
  { id: "idea", kind: "sell", title: "They said no to your idea in four minutes", ask: "What now?",
    story: "You had twenty minutes. They stopped you at four. \"Interesting, but not this year.\" You still think it is right.",
    ways: [
      { do: "Send a longer document with all the evidence.", week: "Two people open it. One reads to the end.", years: "The document was good. A competitor did the idea. You were right, and it did not help." },
      { do: "Ask one of them what would have made it an easy yes.", week: "They tell you: it needed no new budget, and it had to help their number.", years: "The second version was smaller, and it was theirs too. It has grown every year since." },
      { do: "Build a small one without asking.", week: "Three evenings. It works, roughly. Someone in another team starts using it.", years: "It is now a normal part of the work. You were also asked, once and firmly, to tell people first." },
    ],
    lesson: { text: "After a no, ask what would have made it an easy yes.", key: "easy yes", plain: "A refusal has conditions in it. Ask for them.", ask: "They said no. You ask what would have made it an... what?" } },
  { id: "newfield", kind: "start", title: "You are the least skilled person in the room", ask: "How do you spend the first month?",
    story: "New field, first Monday. Everyone uses words you do not know. The person beside you is twenty-three and fast. You used to be the one people came to.",
    ways: [
      { do: "Work late to hide it.", week: "You look busy. You rebuild something that already exists.", years: "You got there, slowly and alone. The gap you hid in month one came out in month nine." },
      { do: "Keep a list of words you do not know, and ask about three each day.", week: "The first day is embarrassing. By Friday the twenty-three-year-old is explaining things to you at lunch.", years: "Your list became the guide every new person gets. You are known as someone who learns out loud." },
      { do: "Lean on what you already know, and steer the talk there.", week: "You say one useful thing nobody had thought of.", years: "You stayed the person from the old field. Useful, and always half outside." },
    ],
    lesson: { text: "In a new field, ask three small questions a day. Early questions are cheap, and late ones are expensive.", key: "cheap", plain: "People expect a newcomer to ask. That patience runs out.", ask: "Late questions are expensive. What are early ones?" } },
  { id: "yesagain", kind: "no", title: "One more thing, by Friday", ask: "What do you answer?",
    story: "Your manager's manager stops at your desk. \"You are the only one I trust with this.\" It would take the whole week. You already have a week of work.",
    ways: [
      { do: "Say yes. You will find the time.", week: "You find it between ten and two at night. Both things are fine. Neither is good.", years: "You are the one they trust with everything urgent. The important work went to somebody who had time to think." },
      { do: "Say you can, and ask which of the other two should wait.", week: "A pause. \"Good question.\" One of them turns out not to matter.", years: "They bring you decisions now, not only tasks. It started with that question." },
      { do: "Say no, you are full.", week: "They nod and walk on. You finish your own work well.", years: "Your work was strong, and it was seen less often. You had to find other ways to be in the room." },
    ],
    lesson: { text: "Do not answer yes or no. Ask which of the other things should wait.", key: "wait", plain: "It turns a favour into a choice about what matters, and gives that choice to the person who can make it.", ask: "You are full, and something new arrives. You ask which of the other things should do what?" } },
];
