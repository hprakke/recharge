using System.Collections.Generic;
using System.Linq;
using Recharge.Net;

namespace Recharge.Tests.Net;

public class KeyBindingsTests
{
    private static readonly HashSet<string> Known = new(new[]
    {
        "A", "B", "C", "N", "V", "Y", "Tab", "LeftAlt", "RightAlt", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "Space",
    }, System.StringComparer.OrdinalIgnoreCase);

    private static string? Norm(string k) => Known.FirstOrDefault(x => string.Equals(x, k, System.StringComparison.OrdinalIgnoreCase));

    [Fact]
    public void Defaults_Are_The_Old_Keys()
    {
        var b = KeyBindings.Parse(null, Norm);
        Assert.Equal("B", b.KeyOf("emote"));
        Assert.Equal("Tab", b.KeyOf("playerList"));
        Assert.Equal("V", b.KeyOf("spectate"));
        Assert.Equal("Y", b.KeyOf("readyYes"));
        Assert.Equal("N", b.KeyOf("readyNo"));
        Assert.Equal("F4", b.KeyOf("lobbyPanel"));
        Assert.Equal("F5", b.KeyOf("practiceSave"));
        Assert.Equal("F9", b.KeyOf("practiceLoad"));
        Assert.Empty(b.Problems);
        Assert.Equal(KeyBindings.DefaultPhrases, b.Phrases);
    }

    [Fact]
    public void Defaults_Have_No_Duplicate_Keys()
    {
        var keys = KeyBindings.Actions.Select(a => a.Default.ToLowerInvariant()).ToList();
        Assert.Equal(keys.Count, keys.Distinct().Count());
    }

    [Fact]
    public void Default_File_Parses_Back_To_Defaults()
    {
        var b = KeyBindings.Parse(KeyBindings.DefaultFile(), Norm);
        Assert.Empty(b.Problems);
        foreach (var a in KeyBindings.Actions) Assert.Equal(Norm(a.Default), b.KeyOf(a.Name));
        Assert.Equal(KeyBindings.DefaultPhrases, b.Phrases);
    }

    [Fact]
    public void Rebinds_Comments_Case_And_None()
    {
        var b = KeyBindings.Parse("# hi\r\nEMOTE = c   # a comment\r\nspectate=none\r\nreadyNo = Banana\r\n", Norm);
        Assert.Equal("C", b.KeyOf("emote"));
        Assert.False(b.IsBound("spectate"));
        Assert.Equal("N", b.KeyOf("readyNo")); // not a key name: default kept, reported
        Assert.Single(b.Problems);
    }

    [Fact]
    public void Swapping_Two_Keys_Works()
    {
        var b = KeyBindings.Parse("emote = V\nspectate = B", Norm);
        Assert.Equal("V", b.KeyOf("emote"));
        Assert.Equal("B", b.KeyOf("spectate"));
        Assert.Empty(b.Problems);
    }

    [Fact]
    public void Taking_Anothers_Default_Unbinds_It_With_A_Note()
    {
        var b = KeyBindings.Parse("emote = V", Norm);
        Assert.Equal("V", b.KeyOf("emote"));
        Assert.False(b.IsBound("spectate"));
        Assert.Contains(b.Problems, p => p.StartsWith("spectate"));
    }

    [Fact]
    public void Two_Actions_Asking_One_Key_The_Later_Falls_Back()
    {
        var b = KeyBindings.Parse("emote = A\nspectate = A", Norm);
        Assert.Equal("A", b.KeyOf("emote"));
        Assert.Equal("V", b.KeyOf("spectate"));
        Assert.Contains(b.Problems, p => p.StartsWith("spectate"));
    }

    [Fact]
    public void Fallback_Taken_Too_Leaves_Unbound()
    {
        // spectate asks for A (emote's), and its default V was asked for by playerList.
        var b = KeyBindings.Parse("emote = A\nplayerList = V\nspectate = A", Norm);
        Assert.Equal("V", b.KeyOf("playerList"));
        Assert.False(b.IsBound("spectate"));
    }

    [Fact]
    public void Unknown_Lines_Reported_Not_Fatal()
    {
        var b = KeyBindings.Parse("bogus = A\nno equals sign\nphrase9 = x\nemote = A", Norm);
        Assert.Equal("A", b.KeyOf("emote"));
        Assert.Equal(3, b.Problems.Count);
    }

    [Fact]
    public void Phrases_Override_And_Are_Capped()
    {
        var b = KeyBindings.Parse("phrase1 = gg wp\nphrase8 = " + new string('x', 200), Norm);
        Assert.Equal("gg wp", b.Phrases[0]);
        Assert.Equal(KeyBindings.MaxPhraseLength, b.Phrases[7].Length);
        Assert.Equal(KeyBindings.DefaultPhrases[1], b.Phrases[1]);
    }

    [Fact]
    public void Clashes_With_Game_Keys_Listed()
    {
        var b = KeyBindings.Parse(null, Norm);
        var clashes = b.ClashesWith(new[] { "tab", "Space", "", "Enter" });
        Assert.Equal(new[] { ("playerList", "Tab") }, clashes);
    }
}

public class QuickChatTests
{
    [Fact]
    public void Sends_Phrase_With_Cooldown_And_Burst_Limit()
    {
        var q = new QuickChat(KeyBindings.DefaultPhrases);
        Assert.Equal("Good game!", q.Send(0, 0));
        Assert.Null(q.Send(1, 0.5));          // cooldown
        Assert.Equal("Nice!", q.Send(1, 2));
        Assert.Equal("Thanks!", q.Send(7, 4));
        Assert.Null(q.Send(0, 6));            // 3 in 10 s
        Assert.Equal("Good game!", q.Send(0, 10.5));
    }

    [Fact]
    public void Out_Of_Range_Or_Blank_Sends_Nothing()
    {
        var q = new QuickChat(new[] { "a", " " });
        Assert.Null(q.Send(-1, 0));
        Assert.Null(q.Send(1, 0));
        Assert.Null(q.Send(2, 0));
        Assert.Equal("a", q.Send(0, 0));
        Assert.StartsWith("1 a", q.Hint());
    }
}

public class NameTagsTests
{
    [Fact]
    public void Fades_Between_Near_And_Far()
    {
        Assert.Equal(1, NameTags.Alpha(NameTagMode.Fade, 5, 1));
        Assert.Equal(1, NameTags.Alpha(NameTagMode.Fade, NameTags.Near * 2, 2));
        var mid = NameTags.Alpha(NameTagMode.Fade, (NameTags.Near + NameTags.Far) / 2, 1);
        Assert.InRange(mid, 0.45, 0.55);
        Assert.Equal(0, NameTags.Alpha(NameTagMode.Fade, NameTags.Far + 1, 1));
        Assert.True(NameTags.Alpha(NameTagMode.Fade, 12, 1) > NameTags.Alpha(NameTagMode.Fade, 20, 1));
    }

    [Fact]
    public void Always_And_Hidden_Ignore_Distance_And_Cycle()
    {
        Assert.Equal(1, NameTags.Alpha(NameTagMode.Always, 1000, 1));
        Assert.Equal(0, NameTags.Alpha(NameTagMode.Hidden, 0, 1));
        Assert.Equal(NameTagMode.Always, NameTags.Next(NameTagMode.Fade));
        Assert.Equal(NameTagMode.Hidden, NameTags.Next(NameTagMode.Always));
        Assert.Equal(NameTagMode.Fade, NameTags.Next(NameTagMode.Hidden));
    }
}

public class CoursePbTableTests
{
    [Fact]
    public void Rows_Sorted_Unfinished_Dashed_Sum_Of_Bests()
    {
        var text = CoursePbTable.Render(new[]
        {
            new CourseTime(0, 2, 30.5),
            new CourseTime(0, 1, 12.25),
            new CourseTime(0, 3, 0),
            new CourseTime(0, 4, float.MaxValue),
        });
        Assert.True(text.IndexOf("Course 1") < text.IndexOf("Course 2"));
        Assert.Contains("12.25", text);
        Assert.Contains("Sum of bests (2/4)<pos=62%>42.75", text);
        Assert.DoesNotContain("Area", text);
    }

    [Fact]
    public void Running_Course_Marked_With_Pace_And_Duplicates_Merged()
    {
        var text = CoursePbTable.Render(new[]
        {
            new CourseTime(1, 1, 20, running: true, current: 5),
            new CourseTime(1, 1, 18),
            new CourseTime(2, 1, 0),
        });
        Assert.Contains("> Area 1 · Course 1<pos=62%>18.00", text);
        Assert.Contains(SplitPace.Ahead, text);
        Assert.Equal(2, text.Split('\n').Count(l => l.Contains("Course 1")));
    }

    [Fact]
    public void Empty_Says_So()
    {
        Assert.Contains("No courses", CoursePbTable.Render(new CourseTime[0]));
        Assert.Null(CoursePbTable.BestOf(double.NaN));
        Assert.Null(CoursePbTable.BestOf(-1));
        Assert.Equal(3.5, CoursePbTable.BestOf(3.5));
    }
}

public class InputDisplayTests
{
    [Fact]
    public void Directions_From_Vector_With_Dead_Zone()
    {
        var s = InputState.From(0.9, -0.2, jump: true, dash: false, reset: false);
        Assert.True(s.Right);
        Assert.False(s.Left || s.Up || s.Down);
        Assert.True(s.Jump);
        var text = InputDisplay.Render(s);
        Assert.Contains("<color=" + InputDisplay.On + ">[>]", text);
        Assert.Contains("<color=" + InputDisplay.Off + ">[<]", text);
        Assert.Contains("<color=" + InputDisplay.On + ">JUMP", text);
        Assert.False(new InputState().Any);
    }

    [Fact]
    public void Press_Rate_Counts_Downs_In_The_Last_Second()
    {
        var r = new InputDisplay.PressRate();
        r.Frame(InputState.From(1, 0, true, false, false), 0.0);   // right + jump
        r.Frame(InputState.From(1, 0, true, false, false), 0.1);   // held: no new presses
        r.Frame(InputState.From(0, 0, false, false, false), 0.2);
        r.Frame(InputState.From(0, 0, true, false, false), 0.5);   // jump again
        Assert.Equal(3, r.PerSecond);
        r.Frame(new InputState(), 1.3);
        Assert.Equal(1, r.PerSecond);
    }
}

public class RoundMvpTests
{
    [Fact]
    public void Most_Count_Ties_Go_To_Better_Place_Then_Lower_Id()
    {
        var tags = new Dictionary<int, int> { [1] = 3, [2] = 5, [3] = 5, [4] = 0 };
        var places = new Dictionary<int, int> { [1] = 1, [2] = 3, [3] = 2 };
        var m = RoundMvp.Tag(tags, places)!;
        Assert.Equal(3, m.Id);
        Assert.Equal("5 tags", m.Stat);
        Assert.Equal("MVP · Most tags: Ana (5 tags)", m.Line("Ana"));
        Assert.Equal(2, RoundMvp.Tag(tags)!.Id);
        Assert.Equal("1 infection", RoundMvp.Infection(new Dictionary<int, int> { [9] = 1 })!.Stat);
        Assert.Null(RoundMvp.Tag(new Dictionary<int, int> { [1] = 0 }));
    }

    [Fact]
    public void Hill_Longest_Time()
    {
        var m = RoundMvp.Hill(new Dictionary<int, double> { [1] = 12.4, [2] = 40.0, [3] = 0.2 })!;
        Assert.Equal(2, m.Id);
        Assert.Equal("Longest on the hill", m.Award);
        Assert.Null(RoundMvp.Hill(new Dictionary<int, double> { [1] = 0.5 }));
    }

    [Fact]
    public void Lap_Times_From_Checkpoints()
    {
        // 2 gates, 3 laps: laps end at checkpoints 1, 3, 5.
        var laps = RoundMvp.LapTimes(new[] { 4.0, 10.0, 13.0, 18.0, 21.0 }, 2, 3);
        Assert.Equal(new[] { 10.0, 8.0 }, laps);
        Assert.Empty(RoundMvp.LapTimes(new[] { 1.0 }, 2, 1));
    }

    [Fact]
    public void Fastest_Lap_Across_Racers()
    {
        var times = new Dictionary<int, IReadOnlyList<double>>
        {
            [1] = new[] { 4.0, 10.0, 13.0, 18.0 },  // laps 10, 8
            [2] = new[] { 3.0, 9.5, 12.0, 17.0 },   // laps 9.5, 7.5
            [3] = new double[0],
        };
        var m = RoundMvp.FastestLap(times, 2, 2)!;
        Assert.Equal(2, m.Id);
        Assert.Equal("Fastest lap", m.Award);
        Assert.Equal("7.50, lap 2", m.Stat);
        var run = RoundMvp.FastestLap(new Dictionary<int, IReadOnlyList<double>> { [5] = new[] { 2.0, 6.0 } }, 2, 1)!;
        Assert.Equal("Fastest run", run.Award);
        Assert.Null(RoundMvp.FastestLap(new Dictionary<int, IReadOnlyList<double>> { [5] = new[] { 2.0 } }, 2, 1));
    }
}
