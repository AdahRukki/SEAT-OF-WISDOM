export function getPrincipalComment(avg: number): string {
  if (avg >= 90) return "Outstanding performance! You have demonstrated excellent understanding and consistency. Keep up this remarkable standard.";
  if (avg >= 80) return "A very good result! You are focused and hardworking. Maintain this level of commitment for even greater success.";
  if (avg >= 75) return "Good work! You show clear understanding of your subjects. With a bit more effort, you can reach the top.";
  if (avg >= 70) return "A fairly good performance. You are doing well, but there is still room for improvement. Aim higher next term.";
  if (avg >= 65) return "You have tried, but you can do much better. Put in more effort and stay focused on your studies.";
  if (avg >= 60) return "A fair attempt, but there is a need for greater dedication. Work harder to improve your overall performance.";
  if (avg >= 50) return "You passed, but this performance is not satisfactory. More seriousness and consistent study habits are required.";
  if (avg >= 45) return "You barely passed. Try to be more attentive in class and spend more time revising your work.";
  if (avg >= 40) return "A poor result. You need to put in significant effort and seek help from teachers to strengthen weak areas.";
  return "Very poor performance. You must work very hard and take your studies seriously. Consistent supervision is advised.";
}

