export function resumeToLatex(text: string): string {
  const escapes: Record<string, string> = {
    "\\": "\\textbackslash{}", "&": "\\&", "%": "\\%", "$": "\\$",
    "#": "\\#", "_": "\\_", "{": "\\{", "}": "\\}",
    "~": "\\textasciitilde{}", "^": "\\textasciicircum{}",
  };
  const lines = text.split(/\r?\n/).map((line) => line.replace(/[\\&%$#_{}~^]/g, (value) => escapes[value]));
  const content = lines.map((line, index) => line.trim() ? `${index === 0 ? `\\textbf{${line}}` : line}\\par` : "\\smallskip").join("\n");
  return `\\documentclass[11pt]{article}
\\usepackage[margin=0.65in]{geometry}
\\usepackage[T1]{fontenc}
\\usepackage[utf8]{inputenc}
\\usepackage{hyperref}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{4pt}
\\begin{document}
${content}
\\end{document}
`;
}
